import 'server-only';
import type { HearContent, ItemAudio } from '../../exercises/types';
import { contrast, lookup, sameOn, showIpa, toPhones, type Pron } from '../britfone';
import { isStr, object, text, vettedContentAsync, type Vetted } from '../define';
import { alone, audioUrl, FRAME, framed, withVoices, wordAudio, type Spoken } from '../listen';
import { TaskError, type TaskType } from '../types';

// На слух (Pronunciation In Use): звучит одно слово минимальной пары, ученик выбирает какое.
// Модель даёт пары по guide юнита; пара годна, если оба слова в Britfone, их транскрипции
// отличаются и вся разница — звуки юнита (замена или добавление: plane/plan, walk/walked).
// Какое слово звучит — выбирает код. Звук этого слова сверяется фонемами phonemizer в голосе
// пункта (specs/exercise-spec.md §4.2). Пункты 2, 4, 6 — слово отдельно (Wiktionary или Piper),
// 1, 3, 5 — в рамке «Write the word … here.» (Piper).

type Item = HearContent['items'][number];

/** Звуки юнита — строки «- /eɪ/ — plane, …» раздела «## Звуки» guide, в фонемах Britfone. */
export function unitSounds(guide: string): string[][] {
    const section = guide.split(/^## /m).find((s) => s.startsWith('Звуки')) ?? '';
    return section.split('\n').flatMap((l) => {
        const ipa = l.match(/^- \/([^/]+)\//)?.[1];
        const phones = ipa ? toPhones(ipa) : null;
        return phones ? [phones] : [];
    });
}

const show = (p: string[]) => (p.length ? `/${p.join('')}/` : '—');

type Pair = { words: string[]; correct: number; explain_ru: string; prons: Pron[]; from: number; to: number };

/** Пара по словарю; звучащее слово выбирается здесь же, случайно. */
function vetPair(i: unknown, sounds: string[][]): Vetted<Pair> {
    const o = (i ?? {}) as { first?: unknown; second?: unknown; explain_ru?: unknown };
    const words = isStr(o.first) && isStr(o.second) ? [o.first, o.second].map((w) => w.trim().toLowerCase()) : [];
    const name = words.join('/') || '?';
    if (words.length !== 2 || !words.every((w) => /^[a-z][a-z'-]*$/.test(w)) || words[0] === words[1]) return { rejected: `${name} — не той формы` };
    const prons: Pron[] = [];
    for (const w of words) {
        const list = lookup(w);
        if (!list) return { rejected: `${name} — ${w} нет в словаре` };
        if (new Set(list.map((p) => p.phones.join(' '))).size > 1) return { rejected: `${name} — у ${w} варианты произношения расходятся` };
        prons.push(list[0]);
    }
    const c = contrast(prons[0].phones, prons[1].phones);
    if (!c.a.length && !c.b.length) return { rejected: `${name} — транскрипции совпадают (${showIpa(prons[0])})` };
    const isUnit = (p: string[]) => !p.length || sounds.some((s) => s.join(' ') === p.join(' '));
    if (!isUnit(c.a) || !isUnit(c.b)) return { rejected: `${name} — разница ${show(c.a)} ↔ ${show(c.b)} не звуки юнита (${showIpa(prons[0])} ${showIpa(prons[1])})` };
    const correct = Math.random() < 0.5 ? 0 : 1;
    const mid = correct === 0 ? c.a : c.b;
    return { item: { words, correct, explain_ru: isStr(o.explain_ru) ? o.explain_ru : '', prons, from: c.start, to: c.start + mid.length } };
}

/** Звучит ли слово голосом espeak так же, как в словаре, там, где пара различается. */
async function spokenOk(p: Pair, voice: string): Promise<string | undefined> {
    const dict = p.prons[p.correct];
    const word = p.words[p.correct];
    for (const [how, spoken] of [['отдельно', alone(word)], ['в рамке', framed(word)]] as [string, Spoken][]) {
        const e = await spoken(voice);
        if (!e) return `${word} — ${how}: фраза разбилась на слова иначе`;
        if (!sameOn(e.phones, dict.phones, p.from, p.to)) return `${word} — ${how} phonemizer ${showIpa(e)}, словарь ${showIpa(dict)}`;
    }
}

async function vetAll(raw: unknown[], guide: string, area: string): Promise<Vetted<Item>[]> {
    const sounds = unitSounds(guide);
    if (!sounds.length) throw new TaskError('В guide юнита нет звуков (## Звуки): пары не с чем сверить');
    const pairs = raw.map((i) => vetPair(i, sounds));
    const voiced = await withVoices(area, pairs, spokenOk);
    // Пункт по счёту среди годных: чётные — слово отдельно, нечётные — в рамке.
    let n = 0;
    return Promise.all(voiced.map(async (v): Promise<Vetted<Item>> => {
        if (!('item' in v)) return v;
        const { words, correct, explain_ru, prons, voice } = v.item;
        const word = words[correct];
        const own = { voice: voice.voice, speaker: voice.speaker };
        const audio: ItemAudio = ++n % 2 === 0 ? await wordAudio(word, voice) : { text: FRAME(word), ...own };
        return {
            item: {
                words, correct, explain_ru, ipa: prons.map(showIpa), audio,
                both: { text: `${words[0]}. ${words[1]}.`, ...own }, voice_name: voice.name,
            },
        };
    }));
}

export const hear = {
    type: 'hear',
    items: 6,

    /**
     * Пара — два поля, а не массив: длину массива structured outputs не ограничивают, и модель
     * у юнита 12 не останавливалась до max_tokens. Словарь, звуки юнита и звучащее слово держит normalize.
     */
    outputSchema: object({
        instructions_ru: text(),
        items: {
            type: 'array',
            items: object({
                first: text('one English word'),
                second: text('the other word of the pair'),
                explain_ru: text('one short sentence: how the two words differ in sound'),
            }),
        },
    }),

    // Размышление модели — по умолчанию (high). На output_config.effort low генерация шла 3–5 с вместо 13–23,
    // но valid_items упал с 0.96 до 0.72, judge_pair — с 0.88 до 0.78 (evals 2026-12-11 16:45).

    normalize: (raw, plan, guide, area) => vettedContentAsync(raw, plan, (items) => vetAll(items, guide, area)),

    publicContent: ({ instructions_ru, items }, id) => ({ instructions_ru, items: items.map(({ words }, i) => ({ words, audio: audioUrl(id, i) })) }),

    audio: (c) => c.items.map((i) => [i.audio, i.both]),

    /** Звучащее слово — в скобках: plane/[plan]. */
    sentences: (c) => c.items.map((i) => i.words.map((w, k) => (k === i.correct ? `[${w}]` : w)).join('/')),

    parseAnswer(raw, content) {
        const ok = Array.isArray(raw) && raw.length === content.items.length
            && raw.every((v, i) => v === null || (Number.isInteger(v) && v >= 0 && v < content.items[i].words.length));
        if (!ok) throw new TaskError(`Нужно ответов: ${content.items.length}, по одному на пункт`);
        return raw as (number | null)[];
    },

    check: {
        by: 'key',
        score: (content, answer) => content.items.map((it, i) => answer[i] === it.correct),
    },
} satisfies TaskType<'hear'>;
