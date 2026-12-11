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

// --- Фонемы espeak (phonemizer) ↔ Britfone: проверка звука в hear и stressear ---
// Таблица снята сверкой всего словаря (~16 тыс. слов) с фонемами голосов en-gb-x-rp и en:
// после неё расходятся единицы процентов слов, и это настоящие расхождения (s/z, редукция).

/** Токены espeak из нескольких символов; разбор жадный, от длинных. */
const ESPEAK_MULTI = ['aɪə', 'aʊə', 'tʃ', 'dʒ', 'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'əʊ', 'iə', 'eə', 'ʊə', 'iː', 'uː', 'ɑː', 'ɔː', 'ɜː', 'ɪə'];

/** Символы espeak, которые Britfone пишет иначе; трифтонги espeak у Britfone — две фонемы. a — у голоса en (plˈan). */
const ESPEAK_TO_BRIT: Record<string, string[]> = {
    ɐ: ['ə'], ʌ: ['ɐ'], ɡ: ['g'], iə: ['ɪə'], eə: ['ɛə'], aɪə: ['aɪ', 'ə'], aʊə: ['aʊ', 'ə'], a: ['æ'],
};

/**
 * Фонемы одного слова от phonemizer («fətˈɒɡɹəfɪ») → фонемы Britfone с ударением. Знак ударения
 * espeak стоит перед гласной (иногда перед слогом) — относится к ближайшей гласной после него.
 */
export function fromEspeak(s: string): Pron {
    const pron: Pron = { phones: [], primary: null, secondary: [] };
    let mark: 'ˈ' | 'ˌ' | null = null;
    for (let i = 0; i < s.length;) {
        const ch = s[i];
        if (ch === 'ˈ' || ch === 'ˌ') { mark = ch; i++; continue; }
        if (/\s/.test(ch)) { i++; continue; }
        const t = ESPEAK_MULTI.find((m) => s.startsWith(m, i)) ?? ch;
        i += t.length;
        for (const p of ESPEAK_TO_BRIT[t] ?? [t]) {
            if (mark && isVowel(p)) {
                if (mark === 'ˈ' && pron.primary == null) pron.primary = pron.phones.length;
                else if (mark === 'ˌ') pron.secondary.push(pron.phones.length);
                mark = null;
            }
            pron.phones.push(p);
        }
    }
    return pron;
}

/** Безударное конечное «y» (happy): espeak пишет ɪ, Britfone — i. При сверке это один звук. */
const same = (a: string, b: string) => a === b || (a === 'i' ? 'ɪ' : a) === (b === 'i' ? 'ɪ' : b);

/** Номер ударной гласной (0 — первая) и число гласных. */
export function stressOf(p: Pron): { stressed: number; vowels: number } {
    const vowels = p.phones.flatMap((x, i) => (isVowel(x) ? [i] : []));
    return { stressed: p.primary == null ? -1 : vowels.indexOf(p.primary), vowels: vowels.length };
}

/**
 * Разница двух слов: общее начало и конец отрезаны, остаются середины — что одно слово
 * меняет или добавляет к другому (plan/plane: æ | eɪ; walk/walked: — | t).
 */
export function contrast(a: string[], b: string[]): { start: number; a: string[]; b: string[] } {
    let start = 0;
    while (start < a.length && start < b.length && same(a[start], b[start])) start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && same(a[a.length - 1 - end], b[b.length - 1 - end])) end++;
    return { start, a: a.slice(start, a.length - end), b: b.slice(start, b.length - end) };
}

/**
 * Совпадает ли звучащее (espeak) с Britfone на отрезке [from, to) — там, где пара различается.
 * Выравнивание по расстоянию правки: каждая фонема отрезка должна встать против такой же, и
 * внутри отрезка и на его краях (у пустого — на его месте) не должно быть лишних фонем espeak.
 * Расхождения вне отрезка (редукция в другом слоге) звуку юнита не мешают.
 */
export function sameOn(spoken: string[], dict: string[], from: number, to: number): boolean {
    const m = dict.length, n = spoken.length;
    const D = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (same(dict[i - 1], spoken[j - 1]) ? 0 : 1));
        }
    }
    // Обратный ход: i — позиция в словаре; вставка espeak между dict[i-1] и dict[i] — «на месте i».
    for (let i = m, j = n; i > 0 || j > 0;) {
        const inside = i - 1 >= from && i - 1 < to;
        if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (same(dict[i - 1], spoken[j - 1]) ? 0 : 1)) {
            if (inside && !same(dict[i - 1], spoken[j - 1])) return false;
            i--; j--;
        } else if (i > 0 && D[i][j] === D[i - 1][j] + 1) {
            if (inside) return false;
            i--;
        } else {
            if (i >= from && i <= to) return false;
            j--;
        }
    }
    return true;
}
