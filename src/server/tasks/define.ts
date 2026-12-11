import type { OpenAnswer } from '../exercises/types';
import { TaskError } from './types';

// Общие детали определений типов (tasks/<type>/index.ts): схемы ответа, разбор ответа модели и ученика.

export const BAD_FORMAT = 'Claude ответил в неожиданном формате. Попробуй ещё раз.';

export const isStr = (v: unknown): v is string => typeof v === 'string';

/** Объект со всеми полями обязательными и без лишних — так требует structured outputs. Порядок полей — порядок в ответе. */
export const object = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
export const text = (description?: string) => ({ type: 'string', ...(description && { description }) });

/**
 * Пункты закрытого задания (gap, choice) — как normalizeEx прототипа: пункты не той формы
 * отбрасываются; ни одного годного — ошибка. План фокуса прорежается вместе с пунктами,
 * чтобы focus[i] по-прежнему описывал items[i].
 */
export function closedContent<Item>(d: unknown, plan: string[], item: (i: unknown) => Item | null) {
    const o = (d ?? {}) as { instructions_ru?: unknown; items?: unknown };
    const all = (Array.isArray(o.items) ? o.items : []).map(item);
    const kept = all.flatMap((it, k) => (it ? [k] : []));
    if (!kept.length) throw new TaskError(BAD_FORMAT);
    return {
        instructions_ru: isStr(o.instructions_ru) ? o.instructions_ru : '',
        items: kept.map((k) => all[k]!),
        focus: kept.map((k) => plan[k] ?? ''),
    };
}

/** Пункт после сверки: годный — или причина, по которой он отброшен. */
export type Vetted<Item> = { item: Item } | { rejected: string };

/**
 * Пункты закрытого задания со сверкой по словарю (sound, stress): как closedContent, но причины
 * отброса сохраняются в content.rejected — по ним evals видят, что именно отбраковано.
 * Ни одного годного — ошибка генерации.
 */
export function vettedContent<Item>(d: unknown, plan: string[], vet: (i: unknown) => Vetted<Item>) {
    return assemble(d, plan, rawItems(d).map(vet));
}

/**
 * То же со сверкой, которой нужны все пункты сразу и время (hear, stressear: фонемы, голоса,
 * Wiktionary): vetAll получает пункты ответа модели и отдаёт вердикты в том же порядке.
 */
export async function vettedContentAsync<Item>(d: unknown, plan: string[], vetAll: (items: unknown[]) => Promise<Vetted<Item>[]>) {
    return assemble(d, plan, await vetAll(rawItems(d)));
}

const rawItems = (d: unknown): unknown[] => {
    const items = (d as { items?: unknown } | null)?.items;
    return Array.isArray(items) ? items : [];
};

function assemble<Item>(d: unknown, plan: string[], all: Vetted<Item>[]) {
    const o = (d ?? {}) as { instructions_ru?: unknown };
    const kept = all.flatMap((v, k) => ('item' in v ? [k] : []));
    const rejected = all.flatMap((v) => ('rejected' in v ? [v.rejected] : []));
    if (!kept.length) {
        throw new TaskError(rejected.length
            ? `Ни один пункт не прошёл сверку со словарём (${rejected.length}). Попробуй ещё раз.`
            : BAD_FORMAT);
    }
    return {
        instructions_ru: isStr(o.instructions_ru) ? o.instructions_ru : '',
        items: kept.map((k) => (all[k] as { item: Item }).item),
        focus: kept.map((k) => plan[k] ?? ''),
        ...(rejected.length && { rejected }),
    };
}

/** Ответ на открытое задание: непустой текст. */
export function parseOpenAnswer(raw: unknown): OpenAnswer {
    const text = (raw as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || !text.trim()) throw new TaskError('Ответ пустой');
    return { text: text.trim() };
}
