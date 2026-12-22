import type { EntryType, MerriamAudio } from '../dictionary/types';
import { phraseKey } from '../dictionary/normalize';

// Звук Merriam-Webster Learner's Dictionary (US) для записей словарика (specs/dictionary-spec.md, «Звук»).
// Запрос — один раз при сохранении записи. Без ключа MERRIAM_WEBSTER_KEY источник пропускается.
// Без server-only: разбор ответа и адрес звука проверяют тесты.

const API = 'https://www.dictionaryapi.com/api/v3/references/learners/json/';
const TIMEOUT_MS = 5000;

/**
 * Адрес файла по имени из prs[].sound.audio (документация API, «Audio»): подкаталог — bix, gg,
 * number (начинается с цифры или знака) или первая буква имени.
 */
export function mwAudioUrl(base: string, format: 'mp3' | 'wav' | 'ogg' = 'mp3'): string {
    const dir = base.startsWith('bix') ? 'bix' : base.startsWith('gg') ? 'gg' : /^[^a-z]/i.test(base) ? 'number' : base[0].toLowerCase();
    return `https://media.merriam-webster.com/audio/prons/en/us/${format}/${dir}/${base}.${format}`;
}

type Prs = { sound?: { audio?: unknown } }[];
type Raw = {
    hwi?: { hw?: unknown; prs?: Prs };
    fl?: unknown;
    uros?: { ure?: unknown; fl?: unknown; prs?: Prs }[];
    dros?: { drp?: unknown; gram?: unknown; prs?: Prs }[];
};

/** Части речи заголовка (fl) для типов записи. У фраз (dros) части речи нет — сверка по gram. */
const FL: Partial<Record<EntryType, string[]>> = {
    noun: ['noun', 'plural noun'],
    verb: ['verb'],
    adjective: ['adjective'],
    adverb: ['adverb'],
    phrasal_verb: ['phrasal verb'],
};
const PHRASE_TYPES: EntryType[] = ['phrasal_verb', 'collocation', 'idiom', 'phrase', 'other'];

/** Заголовок или фраза без звёздочек слогов и разметки {it}…{/it}. */
const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\{\/?[^}]*\}/g, '').replace(/\*/g, '') : '');
const firstSound = (prs: Prs | undefined) => prs?.map((p) => p.sound?.audio).find((a): a is string => typeof a === 'string' && !!a) ?? null;

/**
 * Звук из ответа API: заголовок статьи (или производное слово uros) совпадает с token и его часть
 * речи — с type; или фраза статьи (dros) совпадает с token, а type — фразовый (у фразового глагола
 * gram «phrasal verb»). Совпадение — по phraseKey: someone/something словаря = sb/sth токена.
 * Не нашлось или у совпавшего нет звука — null.
 */
export function pickMerriam(data: unknown, token: string, type: EntryType): MerriamAudio | null {
    if (!Array.isArray(data)) return null;
    const key = phraseKey(token);
    const fls = FL[type] ?? [];
    for (const e of data as Raw[]) {
        if (!e || typeof e !== 'object') continue;   // не нашлось — массив строк-подсказок
        const heads = [
            { text: e.hwi?.hw, fl: e.fl, prs: e.hwi?.prs },
            ...(e.uros ?? []).map((u) => ({ text: u.ure, fl: u.fl, prs: u.prs })),
        ];
        for (const h of heads) {
            if (phraseKey(clean(h.text)) !== key || !fls.includes(String(h.fl))) continue;
            const mw = firstSound(h.prs);
            if (mw) return { mw };
        }
        if (!PHRASE_TYPES.includes(type)) continue;
        for (const d of e.dros ?? []) {
            if (phraseKey(clean(d.drp)) !== key) continue;
            if ((d.gram === 'phrasal verb') !== (type === 'phrasal_verb')) continue;
            const mw = firstSound(d.prs);
            if (mw) return { mw };
        }
    }
    return null;
}

/**
 * Звук токена из Merriam-Webster Learner's; нет ключа, ответа или совпадения — null. query — что искать
 * (у выражения — его неизменная часть: фраза лежит внутри статьи слова), совпадение — с token.
 */
export async function merriamAudio(query: string, token: string, type: EntryType): Promise<MerriamAudio | null> {
    const key = process.env.MERRIAM_WEBSTER_KEY;
    if (!key) return null;
    try {
        const res = await fetch(`${API}${encodeURIComponent(query)}?key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) return null;
        return pickMerriam(await res.json(), token, type);
    } catch {
        return null;
    }
}
