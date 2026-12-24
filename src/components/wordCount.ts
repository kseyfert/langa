// Счётчик под многострочным полем ответа (catalog-spec.md, «Поля ответов»). Без 'use client': считают и тесты.

/** Слова — куски между пробелами, в которых есть буква или цифра: отдельно стоящие тире и знаки — не слова. */
export function countWords(text: string): number {
    return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function plural(n: number, one: string, few: string, many: string): string {
    const m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}

/** «162 слова · 934 символа»; символы — с пробелами. Пустое поле — пустая строка. */
export function countLabel(text: string): string {
    if (!text) return '';
    const w = countWords(text), c = [...text].length;
    return `${w} ${plural(w, 'слово', 'слова', 'слов')} · ${c} ${plural(c, 'символ', 'символа', 'символов')}`;
}
