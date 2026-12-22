import { contrast, fromEspeak, lookup, showIpa, stressOf, type Pron } from '../tasks/britfone';
import { phonemes } from '../speech/phonemes';
import { speakable } from './normalize';

// Британская транскрипция записи словарика (specs/dictionary-spec.md, «Транскрипция»): слово — из
// Britfone, нет его там или это выражение — phonemizer (en-gb-x-rp), в символах книги, как в заданиях.
// Без server-only: выбор варианта проверяют тесты.

/** Голос espeak для транскрипции выражений — тот же британский RP, что у голосов синтеза. */
export const ESPEAK_RP = 'en-gb-x-rp';

/** Транскрипция для сравнения: без косых черт, пробелов и точек; ASCII-двоеточие и символы Britfone — как в книге. */
const normIpa = (s: string) => s
    .replace(/[/[\]\s.]/g, '').replace(/:/g, 'ː').replace(/g/g, 'ɡ')
    .replace(/ɹ/g, 'r').replace(/ɛ/g, 'e').replace(/ɐ/g, 'ʌ');

/** Расстояние правки по символам. */
function distance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let prev = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const cur = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = cur;
        }
    }
    return row[b.length];
}

/**
 * Вариант Britfone, ближайший к транскрипции-подсказке модели (омографы: record — /ˈrekɔːd/ и
 * /rɪˈkɔːd/). Сравниваются строки в символах книги со знаками ударения — так ударение решает,
 * когда звуки почти совпадают. Равное расстояние — первый вариант словаря.
 */
export function nearestVariant(prons: Pron[], hint: string): Pron {
    const h = normIpa(hint);
    return prons.reduce((best, p) => (distance(normIpa(showIpa(p)), h) < distance(normIpa(showIpa(best)), h) ? p : best));
}

/** Варианты слова, различающиеся транскрипцией (одинаковые строки Britfone — один вариант). */
export function distinctVariants(prons: Pron[]): Pron[] {
    const seen = new Set<string>();
    return prons.filter((p) => !seen.has(showIpa(p)) && !!seen.add(showIpa(p)));
}

export type Transcription = {
    ipa: string;
    /** Произношение одиночного слова из Britfone; null — транскрипция из phonemizer. */
    pron: Pron | null;
    /**
     * Омограф: произношение зависит от значения или части речи (record, lead, use) — признак карточки,
     * только у одиночного слова. Несколько вариантов Britfone сами по себе омографа не делают (family).
     */
    homograph: boolean;
};

/** Одиночное слово (после замены sb/sth): только буквы, апостроф и дефис. */
export const isSingleWord = (token: string) => /^[a-z][a-z'-]*$/i.test(speakable(token).trim());

/**
 * Транскрипция токена. hint — транскрипция модели: при нескольких вариантах Britfone выбирается
 * ближайший к ней, омограф это или нет. homograph — признак карточки.
 */
export async function transcribe(token: string, hint: string, homograph: boolean): Promise<Transcription> {
    const text = speakable(token).trim();
    const single = isSingleWord(text);
    const prons = single ? lookup(text) : null;
    if (prons) {
        const variants = distinctVariants(prons);
        const pron = variants.length > 1 ? nearestVariant(variants, hint) : variants[0];
        return { ipa: showIpa(pron), pron, homograph };
    }
    // Выражение или слово вне словаря: фонемы espeak по словам, каждое — в символах книги.
    const words = (await phonemes(text, ESPEAK_RP)).join(' ').split(/\s+/).filter(Boolean);
    // Транскрипция — из тех же фонем espeak, что и синтез: сверять Piper не с чем, омограф ничего не меняет.
    return { ipa: `/${words.map((w) => showIpa(fromEspeak(w)).slice(1, -1)).join(' ')}/`, pron: null, homograph: single && homograph };
}

/** Совпадает ли произнесённое espeak с выбранным вариантом: те же фонемы и та же ударная гласная. */
export function sameAs(spoken: Pron, chosen: Pron): boolean {
    const d = contrast(spoken.phones, chosen.phones);
    return !d.a.length && !d.b.length && stressOf(spoken).stressed === stressOf(chosen).stressed;
}
