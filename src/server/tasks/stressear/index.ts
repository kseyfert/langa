import 'server-only';
import type { StressearContent } from '../../exercises/types';
import { lookup, showIpa, stressOf } from '../britfone';
import { object, text, vettedContentAsync, type Vetted } from '../define';
import { alone, audioUrl, withVoices, wordAudio } from '../listen';
import { vet as vetStress } from '../stress';
import { TaskError, type TaskType } from '../types';

// Ударение на слух (Pronunciation In Use): слово звучит, ученик выбирает ударный слог.
// Слова и слоги — как у stress, сверка со словарём — её же; сверх неё ударение в фонемах
// phonemizer голосом пункта совпадает с ударением Britfone (specs/exercise-spec.md §4.2).
// Звук — запись Wiktionary, если есть, иначе Piper.

type Item = StressearContent['items'][number];

/** Ударный слог и число гласных голосом espeak — как в словаре. */
async function spokenOk(word: string, voice: string): Promise<string | undefined> {
    const dict = lookup(word)![0];
    const e = await alone(word)(voice);
    const a = stressOf(e!), b = stressOf(dict);
    if (a.vowels !== b.vowels || a.stressed !== b.stressed) return `${word} — phonemizer ${showIpa(e!)}, словарь ${showIpa(dict)}`;
}

async function vetAll(raw: unknown[], area: string): Promise<Vetted<Item>[]> {
    const voiced = await withVoices(area, raw.map(vetStress), (it, voice) => spokenOk(it.word, voice));
    return Promise.all(voiced.map(async (v): Promise<Vetted<Item>> => {
        if (!('item' in v)) return v;
        const { voice, ...it } = v.item;
        return { item: { ...it, audio: await wordAudio(it.word, voice), voice_name: voice.name } };
    }));
}

export const stressear = {
    type: 'stressear',
    items: 6,

    /** Как у stress. */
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

    // Размышление модели — по умолчанию (high). На output_config.effort low генерация шла 4–5 с вместо 14–54,
    // но judge_not_guessable упал с 0.92 до 0.52 (evals 2026-12-11 16:45).

    normalize: (raw, plan, _guide, area) => vettedContentAsync(raw, plan, (items) => vetAll(items, area)),

    publicContent: ({ instructions_ru, items }, id) => ({
        instructions_ru, items: items.map(({ word, syllables }, i) => ({ word, syllables, audio: audioUrl(id, i) })),
    }),

    audio: (c) => c.items.map((i) => [i.audio]),

    /** Как у stress: ударный слог — заглавными. */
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
} satisfies TaskType<'stressear'>;
