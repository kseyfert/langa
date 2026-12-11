import fs from 'node:fs';
import path from 'node:path';

// Словарь британского произношения Britfone (content/britfone/, MIT) — сверка ключа заданий
// sound и stress (specs/exercise-spec.md §4.2): ключу модели не доверяем. Без server-only: зовут и evals.
// Сравнение — по фонемам-токенам в записи Britfone (dʒ, tʃ, eɪ — один токен), без знаков ударения.

/** Корень — литерал: по нему сборка трассирует папку content. */
const FILE = path.join(process.cwd(), 'content', 'britfone', 'britfone.main.3.0.1.csv');

/** Символы книги (English Pronunciation in Use), которые Britfone пишет иначе; остальные совпадают. */
const BOOK_TO_BRIT: Record<string, string> = { e: 'ɛ', ʌ: 'ɐ', r: 'ɹ', eə: 'ɛə', ɡ: 'g' };
const BRIT_TO_BOOK = Object.fromEntries(Object.entries(BOOK_TO_BRIT).filter(([k]) => k !== 'ɡ').map(([k, v]) => [v, k]));
BRIT_TO_BOOK.g = 'ɡ';

/** Гласные Britfone: по ним считаются слоги и ударение. */
const VOWELS = new Set(['ə', 'ɪ', 'i', 'ɛ', 'æ', 'eɪ', 'ɒ', 'iː', 'aɪ', 'ɐ', 'əʊ', 'ɔː', 'uː', 'ɑː', 'ɜː', 'aʊ', 'ɪə', 'ɛə', 'ʊ', 'ɔɪ', 'ʊə']);
export const isVowel = (p: string) => VOWELS.has(p);

/** Произношение: фонемы без знаков ударения и индекс фонемы с главным (ˈ) и второстепенным (ˌ) ударением. */
export type Pron = { phones: string[]; primary: number | null; secondary: number[] };

type Dict = { words: Map<string, Pron[]>; inventory: Set<string> };
let dict: Dict | null = null;

/** Словарь читается один раз за жизнь процесса: ~16 тыс. строк, ~0.4 МБ. */
function load(): Dict {
    if (dict) return dict;
    const words = new Map<string, Pron[]>();
    const inventory = new Set<string>();
    for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) {
        const comma = line.indexOf(',');
        if (comma < 0) continue;
        const key = line.slice(0, comma).replace(/\(\d+\)$/, '').trim();
        const pron: Pron = { phones: [], primary: null, secondary: [] };
        for (const raw of line.slice(comma + 1).trim().split(/\s+/)) {
            const p = raw.replace(/^[ˈˌ]/, '');
            if (raw.startsWith('ˈ')) pron.primary = pron.phones.length;
            if (raw.startsWith('ˌ')) pron.secondary.push(pron.phones.length);
            pron.phones.push(p);
            inventory.add(p);
        }
        const list = words.get(key);
        if (list) list.push(pron);
        else words.set(key, [pron]);
    }
    dict = { words, inventory };
    return dict;
}

/** Варианты произношения слова; null — слова в словаре нет. Регистр не важен. */
export function lookup(word: string): Pron[] | null {
    return load().words.get(word.trim().toUpperCase()) ?? null;
}

/**
 * Звук в символах книги («/ɪz/», «eɪ») → фонемы Britfone; null — есть символ, которого нет в словаре.
 * Разбор жадный, от самого длинного токена: «dʒ» — одна фонема, а не d + ʒ.
 */
export function toPhones(ipa: string): string[] | null {
    const s = ipa.replace(/[/\[\]ˈˌ.\s]/g, '');
    const { inventory } = load();
    const book = new Set([...inventory].map((p) => BRIT_TO_BOOK[p] ?? p));
    book.add('g');   // книга пишет ɡ (U+0261), модель — часто латинскую g
    const out: string[] = [];
    for (let i = 0; i < s.length;) {
        const len = [3, 2, 1].find((n) => book.has(s.slice(i, i + n)));
        if (!len) return null;
        const t = s.slice(i, i + len);
        out.push(BOOK_TO_BRIT[t] ?? t);
        i += len;
    }
    return out.length ? out : null;
}

/** Начала слогов, перед которыми встаёт знак ударения при показе: согласные перед ударной гласной уходят в её слог. */
const ONSETS = new Set([
    'pl', 'pɹ', 'bl', 'bɹ', 'tɹ', 'dɹ', 'kl', 'kɹ', 'gl', 'gɹ', 'fl', 'fɹ', 'θɹ', 'ʃɹ', 'sp', 'st', 'sk', 'sm', 'sn', 'sl', 'sw',
    'tw', 'kw', 'dw', 'pj', 'bj', 'tj', 'dj', 'kj', 'gj', 'mj', 'nj', 'fj', 'vj', 'hj', 'lj', 'sj', 'θj', 'zj',
    'spl', 'spɹ', 'stɹ', 'skɹ', 'skw', 'spj', 'stj', 'skj',
]);

/** Транскрипция в символах книги, как её видит ученик: «/ˈweɪdʒɪz/». Знак ударения — перед слогом, а не перед гласной. */
export function showIpa(p: Pron): string {
    const marks = new Map<number, string>();
    const place = (vowel: number, mark: string) => {
        let start = vowel;
        while (start > 0 && !isVowel(p.phones[start - 1]) && p.phones[start - 1] !== 'ŋ'
            && (vowel - start === 0 || ONSETS.has(p.phones.slice(start - 1, vowel).join('')))) start--;
        marks.set(start, mark);
    };
    if (p.primary != null) place(p.primary, 'ˈ');
    for (const s of p.secondary) place(s, 'ˌ');
    return `/${p.phones.map((x, i) => (marks.get(i) ?? '') + (BRIT_TO_BOOK[x] ?? x)).join('')}/`;
}

/** Есть ли в фонемах подряд идущая последовательность sub. */
export function hasSeq(phones: string[], sub: string[]): boolean {
    for (let i = 0; i + sub.length <= phones.length; i++) if (sub.every((p, k) => phones[i + k] === p)) return true;
    return false;
}

/** Кончаются ли фонемы последовательностью sub. */
export const endsWith = (phones: string[], sub: string[]) =>
    sub.length <= phones.length && sub.every((p, k) => phones[phones.length - sub.length + k] === p);
