import 'server-only';
import type { StressContent } from '../../exercises/types';
import { isVowel, lookup, showIpa, type Pron } from '../britfone';
import { isStr, object, text, vettedContent, type Vetted } from '../define';
import { TaskError, type TaskType } from '../types';

// Ударение по написанию (Pronunciation In Use): на какой слог падает ударение.
// Закрытый, как choice; ключ модели сверяется со словарём Britfone (specs/exercise-spec.md §4.2).

type Item = StressContent['items'][number];

/** Сверка одного варианта произношения: undefined — ключ подтверждён, иначе причина. */
function verdict(p: Pron, syllables: number, correct: number): string | undefined {
    const vowels = p.phones.flatMap((x, i) => (isVowel(x) ? [i] : []));
    if (vowels.length !== syllables) return `гласных в транскрипции ${vowels.length}, слогов ${syllables}`;
    const stressed = p.primary == null ? -1 : vowels.indexOf(p.primary);
    if (stressed !== correct) return stressed < 0 ? 'в транскрипции нет ударения' : `ударный слог ${stressed + 1}, а не ${correct + 1}`;
}

/** Пункт stress: форма, затем словарь. Им же сверяет слова stressear. */
export function vet(i: unknown): Vetted<Item> {
    const o = (i ?? {}) as { word?: unknown; syllables?: unknown; correct?: unknown; explain_ru?: unknown };
    const word = isStr(o.word) ? o.word.trim() : '';
    const syllables = Array.isArray(o.syllables) && o.syllables.every(isStr) ? (o.syllables as string[]).map((x) => x.trim()) : [];
    const correct = Number.isInteger(o.correct) ? (o.correct as number) : -1;
    const name = word || '?';
    if (!/^[a-z][a-z'-]*$/i.test(word) || syllables.length < 2 || syllables.length > 5 || syllables.some((x) => !x) || correct < 0 || correct >= syllables.length) {
        return { rejected: `${name} — не той формы` };
    }
    if (syllables.join('').toLowerCase() !== word.toLowerCase()) return { rejected: `${name} — слоги не складываются в слово` };
    const prons = lookup(word);
    if (!prons) return { rejected: `${name} — нет в словаре` };
    const results = prons.map((p) => verdict(p, syllables.length, correct));
    // Расходятся — если хоть один вариант не подтверждает ключ, а другой подтверждает (record, present).
    if (new Set(results.map((r) => r === undefined)).size > 1) return { rejected: `${name} — варианты произношения расходятся` };
    if (results[0]) return { rejected: `${name} — ${results[0]} (${showIpa(prons[0])})` };
    return { item: { word, syllables, correct, explain_ru: isStr(o.explain_ru) ? o.explain_ru : '', ipa: showIpa(prons[0]) } };
}

export const stress = {
    type: 'stress',
    items: 6,

    /** 2–5 слогов, слоги из слова и сверку со словарём держит normalize. */
    outputSchema: object({
        instructions_ru: text(),
        items: {
            type: 'array',
            items: object({
                word: text('one English word'),
                syllables: { type: 'array', items: text('a syllable by spelling; together they spell the word') },
                correct: { type: 'integer', description: '0-based index of the stressed syllable' },
                explain_ru: text('one short sentence why'),
            }),
        },
    }),

    normalize: (raw, plan) => vettedContent(raw, plan, vet),

    publicContent: ({ instructions_ru, items }) => ({ instructions_ru, items: items.map(({ word, syllables }) => ({ word, syllables })) }),

    /** Ударный слог — заглавными: for-GET. */
    sentences: (c) => c.items.map((i) => i.syllables.map((s, k) => (k === i.correct ? s.toUpperCase() : s.toLowerCase())).join('-')),

    parseAnswer(raw, content) {
        const ok = Array.isArray(raw) && raw.length === content.items.length
            && raw.every((v, i) => v === null || (Number.isInteger(v) && v >= 0 && v < content.items[i].syllables.length));
        if (!ok) throw new TaskError(`Нужно ответов: ${content.items.length}, по одному на пункт`);
        return raw as (number | null)[];
    },

    check: {
        by: 'key',
        score: (content, answer) => content.items.map((it, i) => answer[i] === it.correct),
    },
} satisfies TaskType<'stress'>;
