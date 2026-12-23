import fs from 'node:fs';
import path from 'node:path';
import { isVowel, lookup } from '@/server/tasks/britfone';
import { IRREGULAR, IRREGULAR_BASE, type Forms } from './irregular';

// Направление перевода и три формы глагола (specs/translator-spec.md). Без server-only: зовут тесты.

export type Target = 'en' | 'ru';

/** Куда переводить: кириллицы больше, чем латиницы, — на английский, иначе — на русский. */
export function targetOf(text: string): Target {
    const cyr = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
    const lat = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
    return cyr > lat ? 'en' : 'ru';
}

/** Корень — литерал: по нему сборка трассирует папку content. */
const FILE = path.join(process.cwd(), 'content', 'wordnet', 'verbs.tsv');

/** Частоты WordNet: слово → [глагольных употреблений, всех]. В файле только слова с глагольным значением. */
let verbs: Map<string, [number, number]> | null = null;
function freq(word: string): [number, number] | null {
    if (!verbs) {
        verbs = new Map();
        for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) {
            const [w, v, all] = line.split('\t');
            if (w) verbs.set(w, [Number(v), Number(all)]);
        }
    }
    return verbs.get(word) ?? null;
}

/** Порог доли глагольных употреблений: английский ввод — 0.2, перевод русского инфинитива — 0.03. */
export const VERB_SHARE = { en: 0.2, ru: 0.03 } as const;

/** Глагол ли: есть глагольное значение, и доля глагольных употреблений не меньше порога (частот нет вовсе — глагол). */
export function isVerb(word: string, share: number): boolean {
    const f = freq(word);
    if (!f) return false;
    const [v, all] = f;
    return all === 0 || v / all >= share;
}
const hasVerbSense = (word: string) => freq(word) !== null;

const VOWEL_LETTER = /[aeiou]/;

/**
 * Удвоение конечной согласной перед -ed: одна гласная буква и одна согласная в конце (не w, x, y), и
 * слог ударный — односложное слово или ударение на последнем слоге по Britfone (admitted, но visited).
 * Британское -l- удваивается и без ударения (travelled). Слова нет в Britfone — односложность по буквам.
 */
function doubles(w: string): boolean {
    const m = /(^|[^aeiou])([aeiou])([b-df-hj-np-tvz])$/.exec(w);
    if (!m || (m[2] === 'u' && w.at(-3) === 'q')) return false;
    if (m[3] === 'l') return true;
    const prons = lookup(w);
    if (prons) {
        const p = prons[0];
        const vowels = p.phones.flatMap((ph, i) => (isVowel(ph) ? [i] : []));
        return vowels.length === 1 || (p.primary !== null && p.primary >= vowels.at(-1)!);
    }
    return (w.match(/[aeiouy]+/g)?.length ?? 0) === 1;
}

/** Прошедшее правильного глагола (оно же причастие). */
export function regularPast(w: string): string {
    if (w.endsWith('e')) return `${w}d`;
    if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}ied`;
    if (/[^aeiou]ic$/.test(w)) return `${w}ked`;   // panic → panicked
    if (doubles(w)) return `${w}${w.at(-1)}ed`;
    return `${w}ed`;
}

/** Начальная форма правильного глагола по форме на -ed: проверяется обратным ходом (play ← played). */
function regularBase(w: string): string | null {
    if (!w.endsWith('ed')) return null;
    const stem = w.slice(0, -2);
    const tries = [stem, `${stem}e`, w.slice(0, -1), stem.slice(0, -1), w.endsWith('ied') ? `${w.slice(0, -3)}y` : '', w.endsWith('cked') ? w.slice(0, -3) : ''];
    return tries.find((b) => b && hasVerbSense(b) && !IRREGULAR.has(b) && regularPast(b) === w) ?? null;
}

const formsOf = (base: string): Forms => IRREGULAR.get(base) ?? [base, regularPast(base), regularPast(base)];

/**
 * Начальная форма глагола или null. Форма на входе даёт начальную (went → go); слово, которое и форма
 * неправильного глагола, и отдельный глагол, — форма (found → find), кроме lay: он сам по себе.
 */
function verbBase(word: string, share: number, sure = false): string | null {
    if (word !== 'lay' && IRREGULAR_BASE.has(word)) return IRREGULAR_BASE.get(word)!;
    if (sure ? hasVerbSense(word) : isVerb(word, share)) return word;
    return regularBase(word);
}

const RU_INFINITIVE = /^\p{Script=Cyrillic}+(ть|ти|чь)(ся|сь)?$/u;
const EN_WORD = /^[a-z][a-z'-]*$/;

/**
 * Три формы глагола к переводу или null. Английский ввод — одно слово или «to» + слово (тогда глагол,
 * если глагольное значение есть вообще); русский — инфинитив, а перевод — одно слово («to» отбрасывается).
 */
export function verbForms(source: string, translation: string): Forms | null {
    const src = source.trim().toLowerCase().replace(/[.!?]+$/, '');
    if (targetOf(src) === 'en') {
        if (!RU_INFINITIVE.test(src)) return null;
        const word = translation.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/^to\s+/, '');
        if (!EN_WORD.test(word)) return null;
        const base = verbBase(word, VERB_SHARE.ru);
        return base ? formsOf(base) : null;
    }
    const to = /^to\s+(\S+)$/.exec(src);
    const word = to ? to[1] : src;
    if (!EN_WORD.test(word)) return null;
    const base = verbBase(word, VERB_SHARE.en, !!to);
    return base ? formsOf(base) : null;
}
