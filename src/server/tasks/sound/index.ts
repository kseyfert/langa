import 'server-only';
import type { SoundContent } from '../../exercises/types';
import { endsWith, hasSeq, lookup, showIpa, toPhones, type Pron } from '../britfone';
import { isStr, object, text, vettedContent, type Vetted } from '../define';
import { TaskError, type TaskType } from '../types';

// Звук по написанию (Pronunciation In Use): какой звук дают выделенные буквы слова.
// Закрытый, как choice: генерация моделью, проверка по ключу. Ключ модели сверяется со
// словарём Britfone (specs/exercise-spec.md §4.2): пункт, где словарь не подтверждает ключ, отбрасывается.

type Item = SoundContent['items'][number];

/** Позиция звука из guide юнита, строка «Позиция: любая | конец слова» раздела «## Звуки». Нет строки — любая. */
export function positionOf(guide: string): 'any' | 'end' {
    return /^\s*Позиция:\s*конец слова/im.test(guide) ? 'end' : 'any';
}

const count = (word: string, part: string) => word.split(part).length - 1;

/** Сверка одного варианта произношения: undefined — ключ подтверждён, иначе причина. */
function verdict(p: Pron, options: string[][], correct: number, position: 'any' | 'end'): string | undefined {
    const show = (k: number) => `/${options[k].join('')}/`;
    if (position === 'end') {
        // От самого длинного варианта: /ɪz/ проверяется раньше /z/, иначе wishes «кончалось бы» на /z/.
        const order = options.map((o, k) => k).sort((a, b) => options[b].length - options[a].length);
        const hit = order.find((k) => endsWith(p.phones, options[k]));
        if (hit === undefined) return `транскрипция не кончается ни одним вариантом`;
        if (hit !== correct) return `транскрипция кончается на ${show(hit)}, а не на ${show(correct)}`;
        return;
    }
    if (!hasSeq(p.phones, options[correct])) return `в транскрипции нет ${show(correct)}`;
    const wrong = options.findIndex((o, k) => k !== correct && hasSeq(p.phones, o));
    if (wrong >= 0) return `в транскрипции есть и неверный ${show(wrong)}`;
}

/** Пункт: форма, затем словарь. Причина отброса начинается со слова — так её читают в отчёте evals. */
function vet(i: unknown, position: 'any' | 'end'): Vetted<Item> {
    const o = (i ?? {}) as { word?: unknown; letters?: unknown; options?: unknown; correct?: unknown; explain_ru?: unknown };
    const word = isStr(o.word) ? o.word.trim() : '';
    const letters = isStr(o.letters) ? o.letters.trim().toLowerCase() : '';
    const options = Array.isArray(o.options) && o.options.every(isStr) ? (o.options as string[]).map((x) => x.trim()) : [];
    const correct = Number.isInteger(o.correct) ? (o.correct as number) : -1;
    const name = word || '?';
    if (!/^[a-z][a-z'-]*$/i.test(word) || !letters || options.length < 2 || options.length > 3 || correct < 0 || correct >= options.length) {
        return { rejected: `${name} — не той формы` };
    }
    const lower = word.toLowerCase();
    if (!lower.includes(letters)) return { rejected: `${name} — буквы «${letters}» не из слова` };
    if (position === 'end' && !lower.endsWith(letters)) return { rejected: `${name} — буквы «${letters}» не в конце слова` };
    // Подсвечивается последнее вхождение (у «конца слова» — окончание): при «любой» оно должно быть одно.
    if (position === 'any' && count(lower, letters) > 1) return { rejected: `${name} — буквы «${letters}» в слове не один раз` };
    const sounds = options.map((x) => toPhones(x.match(/\/([^/]+)\//)?.[1] ?? ''));
    if (sounds.some((s) => !s)) return { rejected: `${name} — вариант без звука /…/ в символах книги` };
    const phones = sounds as string[][];
    if (new Set(phones.map((s) => s.join(' '))).size !== phones.length) return { rejected: `${name} — варианты с одним звуком` };
    const prons = lookup(word);
    if (!prons) return { rejected: `${name} — нет в словаре` };
    const results = prons.map((p) => verdict(p, phones, correct, position));
    if (new Set(results.map((r) => r === undefined)).size > 1) return { rejected: `${name} — варианты произношения расходятся` };
    if (results[0]) return { rejected: `${name} — ${results[0]} (${showIpa(prons[0])})` };
    return { item: { word, letters, options, correct, explain_ru: isStr(o.explain_ru) ? o.explain_ru : '', ipa: showIpa(prons[0]) } };
}

export const sound = {
    type: 'sound',
    items: 6,

    /** 2–3 варианта, буквы из слова и сверку со словарём держит normalize. */
    outputSchema: object({
        instructions_ru: text(),
        items: {
            type: 'array',
            items: object({
                word: text('one English word'),
                letters: text('the letters of the word that give the sound, a substring of the word'),
                options: { type: 'array', items: text('"/IPA/ — example word", IPA in the symbols of the book') },
                correct: { type: 'integer' },
                explain_ru: text('one short sentence why'),
            }),
        },
    }),

    normalize: (raw, plan, guide) => vettedContent(raw, plan, (i) => vet(i, positionOf(guide))),

    publicContent: ({ instructions_ru, items }) => ({ instructions_ru, items: items.map(({ word, letters, options }) => ({ word, letters, options })) }),

    sentences: (c) => c.items.map((i) => `${i.word} (${i.letters} → ${i.options[i.correct]})`),

    parseAnswer(raw, content) {
        const ok = Array.isArray(raw) && raw.length === content.items.length
            && raw.every((v, i) => v === null || (Number.isInteger(v) && v >= 0 && v < content.items[i].options.length));
        if (!ok) throw new TaskError(`Нужно ответов: ${content.items.length}, по одному на пункт`);
        return raw as (number | null)[];
    },

    check: {
        by: 'key',
        score: (content, answer) => content.items.map((it, i) => answer[i] === it.correct),
    },
} satisfies TaskType<'sound'>;
