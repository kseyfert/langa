// Чистые правила словарика (specs/dictionary-spec.md): ключ поиска дублей и замена sb / sth.
// Без server-only: их проверяют тесты.

/**
 * Ключ сравнения токенов при поиске записей с тем же token: без регистра, без пробелов по краям,
 * пробелы внутри — по одному; типографские апострофы — обычные (you’re = you're).
 */
export const tokenKey = (s: string) => s.normalize('NFC').replace(/[’‘`]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Токен для озвучки и фонемизации: sb → somebody, sth → something (и с притяжательным 's,
 * sb's → somebody's). Только целые слова: «sthenic» и «sbarro» не трогаются. Регистр слова сохраняется.
 */
export function speakable(token: string): string {
    return token
        .replace(/\bsb\b/gi, (m) => (m[0] === 'S' ? 'Somebody' : 'somebody'))
        .replace(/\bsth\b/gi, (m) => (m[0] === 'S' ? 'Something' : 'something'));
}

/**
 * Ключ сверки фразы Merriam-Webster с токеном: словари пишут «someone / something» там, где у нас
 * sb / sth, и «one's», где у нас your. Остальное — как tokenKey.
 */
export const phraseKey = (s: string) => tokenKey(s)
    .replace(/\b(somebody|someone|sb)\b/g, 'sb')
    .replace(/\b(something|sth)\b/g, 'sth')
    .replace(/\b(one's|your)\b/g, 'your');
