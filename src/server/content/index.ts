import 'server-only';
import fs from 'node:fs';
import { extraTypes, getWorkspace, hasTasks, listUnits, listWorkspaces } from '../catalog';
import { DICTIONARY_PROMPTS, dictionaryPrompt } from '../dictionary';
import { prompts } from '../tasks/prompt';
import { typeOf } from '../tasks/registry';
import { uses } from '../tasks/variety';
import { contentFile, contentPath, readSettings, type WorkspaceSettings } from './settings';

export { contentFile, contentPath, readSettings, type WorkspaceSettings };

export type WorkspaceContent = WorkspaceSettings & { key: string };

/** Настройки области по её id — для юнита: unit.workspaceId. */
export async function workspaceContent(workspaceId: number): Promise<WorkspaceContent> {
    const ws = await getWorkspace(workspaceId);
    if (!ws) throw new Error(`Рабочая область ${workspaceId} не найдена`);
    return { key: ws.key, ...readSettings(ws.key) };
}

type Call = { call: 'generate' | 'grade' | 'dispute'; names: [string, ...string[]] };

/** Файлы промптов вызовов типа: генерация; проверка, если тип проверяется моделью; судья, если тип можно оспорить. */
export function callsOf(type: Parameters<typeof typeOf>[0]): Call[] {
    const def = typeOf(type);
    return [
        { call: 'generate', names: def.items > 1 ? ['generate', 'focus-repeat'] : ['generate'] },
        ...(def.check.by === 'model' ? [{ call: 'grade', names: ['grade-system', 'grade-user'] } satisfies Call] : []),
        ...(def.check.by === 'key' && def.check.dispute ? [{ call: 'dispute', names: ['dispute'] } satisfies Call] : []),
    ];
}

/**
 * Проверка при старте сервера (instrumentation.node.ts): у каждой области из базы есть
 * content/<key>/workspace.yaml с допустимыми значениями, у каждого её типа — нужные md (у gap и choice — и dispute.md)
 * с одной версией на вызов, а имена версий не повторяются между вызовами и областями; у области
 * без тем (topics: []) промпты генерации не используют {{topic}} — иначе подставилась бы пустая тема.
 * Промпты словарика (content/dictionary/) — тоже: есть, с версией, имя версии не повторяется.
 * Иначе — ошибка со всеми проблемами сразу: сервер не должен стартовать с битым содержимым.
 *
 * Возвращает предупреждения — о guide юнитов, с которыми задания выйдут однообразнее (guideWarnings),
 * и о значениях units.types не из типов области (typeWarnings); сервер с ними стартует.
 */
export async function checkContent(): Promise<string[]> {
    const problems: string[] = [];
    const warnings: string[] = [];
    const versions = new Map<string, string>();
    for (const ws of await listWorkspaces()) {
        let settings: WorkspaceSettings;
        try {
            settings = readSettings(ws.key);
        } catch (e) {
            problems.push(fs.existsSync(contentPath(ws.key, 'workspace.yaml'))
                ? (e instanceof Error ? e.message : String(e))
                : `область «${ws.name}» (${ws.id}): нет ${contentFile(ws.key, 'workspace.yaml')}`);
            continue;
        }
        for (const type of settings.types) {
            for (const { call, names } of callsOf(type)) {
                const missing = names.filter((n) => !fs.existsSync(contentPath(ws.key, type, `${n}.md`)));
                if (missing.length) {
                    problems.push(`${contentFile(ws.key, type)}: нет ${missing.map((n) => `${n}.md`).join(', ')}`);
                    continue;
                }
                if (call === 'generate' && !settings.topics.length) {
                    const withTopic = names.filter((n) => /\{\{topic\??\}\}/.test(fs.readFileSync(contentPath(ws.key, type, `${n}.md`), 'utf8')));
                    if (withTopic.length) problems.push(`${contentFile(ws.key, type, withTopic[0] + '.md')}: {{topic}}, а topics в workspace.yaml пуст`);
                }
                try {
                    const { version } = prompts(ws.key, type, names);
                    const where = `${ws.key}/${type}/${call}`;
                    const other = versions.get(version);
                    if (other) problems.push(`версия ${version} — и у ${other}, и у ${where}: имена версий уникальны (exercise-spec §7)`);
                    else versions.set(version, where);
                } catch (e) {
                    problems.push(e instanceof Error ? e.message : String(e));
                }
            }
        }
        warnings.push(...await guideWarnings(ws, settings.types), ...await typeWarnings(ws, settings.types));
    }
    // Словарик — не область, но имена версий его промптов делят одно пространство с областями (exercise-spec §7).
    for (const name of DICTIONARY_PROMPTS) {
        if (!fs.existsSync(contentPath('dictionary', `${name}.md`))) {
            problems.push(`${contentFile('dictionary')}: нет ${name}.md`);
            continue;
        }
        try {
            const { version } = dictionaryPrompt(name);
            const where = `dictionary/${name}`;
            const other = versions.get(version);
            if (other) problems.push(`версия ${version} — и у ${other}, и у ${where}: имена версий уникальны (exercise-spec §7)`);
            else versions.set(version, where);
        } catch (e) {
            problems.push(e instanceof Error ? e.message : String(e));
        }
    }
    if (problems.length) throw new Error(`Содержимое областей с ошибками:\n${problems.map((p) => `- ${p}`).join('\n')}`);
    return warnings;
}

/** Значения units.types, которых нет среди типов области: планировщик и ▶ их игнорируют — скорее всего, опечатка. */
async function typeWarnings(ws: { id: number; name: string }, types: WorkspaceSettings['types']): Promise<string[]> {
    return (await listUnits(ws.id)).flatMap((u) =>
        extraTypes(types, u.types).map((t) => `${ws.name}: юнит ${u.number ?? '—'} (${u.id}) — тип ${t} не из типов области`));
}

/**
 * Юниты с заданиями (guide не пуст), у которых в guide нет раздела «## Употребление» или в нём
 * меньше пунктов, чем предложений в самом длинном задании области (items, exercise-spec §7):
 * план фокуса берётся из этого раздела, без него задания однообразнее. У области без типов — ничего.
 */
async function guideWarnings(ws: { id: number; name: string }, types: WorkspaceSettings['types']): Promise<string[]> {
    if (!types.length) return [];
    const need = Math.max(...types.map((t) => typeOf(t).items));
    return (await listUnits(ws.id)).filter(hasTasks).flatMap((u) => {
        const points = uses(u.guide);
        if (points && points.length >= need) return [];
        const what = points ? `${points.length} из ${need} пунктов в «## Употребление»` : 'нет раздела «## Употребление»';
        return [`${ws.name}: ${u.number ?? '—'}. ${u.title} — ${what}`];
    });
}
