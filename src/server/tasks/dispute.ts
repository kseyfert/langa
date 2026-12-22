import 'server-only';
import { propagateAttributes } from '@langfuse/tracing';
import { getUnit } from '../catalog';
import { workspaceContent } from '../content';
import {
    disputeProblem, getExercise, isOpenEvaluation, saveDispute, savedDispute, statusOf,
    type Answer, type ClosedEvaluation, type ExerciseContent, type ExerciseStatus, type ExerciseType, type ItemDispute,
} from '../exercises';
import { askJson, MODEL_DISPUTE, type JsonSchema } from './claude';
import { BAD_FORMAT, object, text } from './define';
import { prompts, unitValues } from './prompt';
import { typeOf } from './registry';
import { TaskError } from './types';

// Оспаривание неверного пункта закрытого задания (exercise-spec §4.2): ключ генерирует модель,
// в нём бывают пропуски и ошибки. Судья — отдельный вызов с dispute.md типа из области юнита;
// оспорить можно только тип, в определении которого есть check.dispute (gap, choice).

/**
 * Порядок полей — порядок ответа: сначала разбор, потом решение, чтобы решение из него следовало,
 * и объяснение последним — под уже принятое решение. analysis в интерфейс не идёт.
 */
const SCHEMA: JsonSchema = object({
    analysis: text('brief reasoning in English: put the answer into the sentence and check it against the unit rules'),
    decision: { type: 'string', enum: ['accept', 'keep'] },
    explain_ru: text('2–4 sentences in Russian for the learner'),
});

/** Пункт, который можно оспорить: тип с check.dispute и оценка закрытого задания. */
function disputable(type: ExerciseType) {
    const check = typeOf(type).check;
    if (check.by !== 'key' || !check.dispute) throw new TaskError('Задания этого типа не оспариваются');
    return check.dispute;
}

/**
 * Решение судьи по пункту index — без записи: его зовёт и dispute, и временные прогоны судьи.
 * На вход — юнит с guide, инструкция задания, пункт с ключом и ответ ученика; объяснение генератора
 * не передаётся, чтобы не навязывать его логику, и что ответ оспорен — тоже.
 */
export async function judgeItem(type: ExerciseType, unitId: number, content: ExerciseContent, index: number, answer: Answer): Promise<ItemDispute> {
    const describe = disputable(type);
    const unit = await getUnit(unitId);
    const ws = await workspaceContent(unit.workspaceId);
    const p = prompts(ws.key, type, ['dispute']);
    const prompt = p.fill('dispute', {
        ...unitValues(unit),
        instructions: (content as { instructions_ru: string }).instructions_ru,
        ...describe(content as never, index, answer as never),
    });
    const raw = await askJson(prompt, MODEL_DISPUTE, undefined, {
        call: 'dispute', type, promptVersion: p.version, unitId, workspaceId: unit.workspaceId,
    }, SCHEMA) as { decision?: unknown; explain_ru?: unknown };
    const explain = typeof raw.explain_ru === 'string' ? raw.explain_ru.trim() : '';
    if ((raw.decision !== 'accept' && raw.decision !== 'keep') || !explain) throw new TaskError(BAD_FORMAT);
    return { accepted: raw.decision === 'accept', explain_ru: explain, model: MODEL_DISPUTE, prompt_version: p.version, at: new Date().toISOString() };
}

export type DisputeResult = { dispute: ItemDispute; evaluation: ClosedEvaluation; status: ExerciseStatus | null };

/**
 * Оспорить неверный пункт index проверенного закрытого задания. Вызов модели — вне транзакции,
 * запись — saveDispute. Ошибка вызова ничего не пишет: пункт можно оспорить снова. Пункт уже
 * оспорен (ответ первого запроса до клиента не дошёл) — сохранённое решение, без вызова модели.
 */
export async function dispute(exerciseId: number, index: number): Promise<DisputeResult> {
    const ex = await getExercise(exerciseId);
    disputable(ex.type);
    // Попытка у закрытого задания одна; проверка — до вызова, чтобы не платить за заведомый отказ.
    const attempt = ex.attempts.at(-1);
    if (!attempt) throw new TaskError('Сначала ответь на задание');
    const ev = attempt.evaluation;
    if (isOpenEvaluation(ev)) throw new TaskError('Задания этого типа не оспариваются');
    const problem = disputeProblem(ev, index);
    if (problem) throw new TaskError(problem);
    const saved = savedDispute(ev, index);
    if (saved) return { dispute: saved, evaluation: ev, status: statusOf([attempt]) };
    const d = await propagateAttributes({ metadata: { exercise_id: exerciseId, item: index + 1 } },
        () => judgeItem(ex.type, ex.unitId, ex.content, index, attempt.answer));
    const written = await saveDispute(attempt.id, index, d);
    return { dispute: written.dispute, evaluation: written.attempt.evaluation as ClosedEvaluation, status: statusOf([written.attempt]) };
}
