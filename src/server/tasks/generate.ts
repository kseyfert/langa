import 'server-only';
import { getUnit, unitTypes } from '../catalog';
import { workspaceContent } from '../content';
import { isWikiAudio, type ExerciseContent, type ExerciseType } from '../exercises/types';
import { audioFile, SynthesisError } from '../speech/audio';
import { askJson, MODEL_GENERATE } from './claude';
import { prompts, seed, unitValues } from './prompt';
import { typeOf } from './registry';
import { TaskError, type Generated, type TaskType } from './types';
import { plan, recent } from './variety';

/**
 * Тема и недавние задания извне — для evals. Приложение их не передаёт: тема случайная, недавние — из лога.
 * audio: false — не делать звук (evals: им нужна только проверка звука фонемами).
 */
export type GenerateOptions = { topic?: string; recent?: string[]; audio?: boolean };

/**
 * Составить задание по юниту — один конвейер на все типы: тема, недавние задания, план фокуса,
 * промпты типа из содержимого области юнита, вызов модели со схемой типа, его normalize.
 * Чем типы различаются — в их определениях, чем области — в content/<key>/.
 */
export async function generate(type: ExerciseType, unitId: number, opts: GenerateOptions = {}): Promise<Generated<ExerciseType>> {
    const def = typeOf(type);
    const [unit, used] = await Promise.all([getUnit(unitId), opts.recent ?? recent(unitId)]);
    const ws = await workspaceContent(unit.workspaceId);
    if (!ws.types.includes(type)) throw new TaskError(`Тип ${type} не подключён к области`);
    if (!unitTypes(ws.types, unit.types).includes(type)) throw new TaskError(`Тип ${type} не дан юниту ${unit.number ?? unit.id} (units.types)`);
    // Пометка повтора нужна, только когда пунктов в задании больше одного: иначе повторов не бывает.
    const p = prompts<'generate' | 'focus-repeat'>(ws.key, type, def.items > 1 ? ['generate', 'focus-repeat'] : ['generate']);
    // Тем у области нет — темы нет: в exercises.topic пустая строка, промпты области {{topic}} не используют.
    const topic = opts.topic ?? (ws.topics.length ? ws.topics[Math.floor(Math.random() * ws.topics.length)] : '');
    const focus = plan(unit.guide, def.items, def.items > 1 ? (point) => p.fill('focus-repeat', { point }) : undefined);
    const prompt = p.fill('generate', {
        ...unitValues(unit), topic, seed: seed(),
        // Несколько пунктов — нумерованный план, по строке на предложение; один — сам пункт.
        focus: def.items > 1 ? focus.map((f, i) => `${i + 1}. ${f}`).join('\n') : focus[0] ?? '',
        recent: used.map((s) => `- ${s}`).join('\n'),
        ...def.generateValues,
    });
    const raw = await askJson(prompt, MODEL_GENERATE, undefined, {
        call: 'generate', type, promptVersion: p.version, unitId, workspaceId: unit.workspaceId,
    }, def.outputSchema);
    let content = await def.normalize(raw, focus, unit.guide, ws.key);
    if (def.audio && opts.audio !== false) content = await withAudio(def, content);
    return { content, topic, model: MODEL_GENERATE, promptVersion: p.version };
}

type WithItems = { items: unknown[]; focus?: string[]; rejected?: string[] };

/**
 * Звук задания — сейчас, а не при показе: к первому «▶» он уже в кэше. Синтез не похож на речь —
 * пункт отбрасывается с причиной в rejected (как пункты, не прошедшие словарь). Запись Wiktionary
 * не скачалась — не беда, маршрут /api/audio попробует снова; иная ошибка синтеза — ошибка генерации.
 */
async function withAudio<C extends ExerciseContent>(def: TaskType<ExerciseType>, content: C): Promise<C> {
    const names = def.sentences(content);
    const problems = await Promise.all(def.audio!(content).map(async (list, i) => {
        for (const a of list) {
            try {
                await audioFile(a);
            } catch (e) {
                if (e instanceof SynthesisError) return `${names[i]} — ${e.message}`;
                if (!isWikiAudio(a)) throw e;
                console.error(e);
            }
        }
    }));
    if (problems.every((p) => p === undefined)) return content;
    const c = content as unknown as WithItems;
    const keep = problems.flatMap((p, i) => (p === undefined ? [i] : []));
    const rejected = [...(c.rejected ?? []), ...problems.filter((p): p is string => p !== undefined)];
    if (!keep.length) throw new TaskError(`Синтез речи не удался ни в одном пункте: ${rejected.at(-1)}`);
    return { ...c, items: keep.map((i) => c.items[i]), ...(c.focus && { focus: keep.map((i) => c.focus![i]) }), rejected } as unknown as C;
}
