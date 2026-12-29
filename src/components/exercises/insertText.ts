/**
 * Распознанный текст — на место курсора (или вместо выделения), набранное остаётся. Пробел добавляется,
 * только если без него слова слиплись бы; caret — позиция сразу за вставкой.
 */
export function insertText(value: string, start: number, end: number, text: string): { value: string; caret: number } {
    const piece = text.trim();
    if (!piece) return { value, caret: end };
    const before = value.slice(0, start);
    const after = value.slice(end);
    const lead = before && !/\s$/.test(before) ? ' ' : '';
    // Знак препинания после вставки прилипает к ней, как при наборе.
    const tail = after && !/^[\s.,;:!?)]/.test(after) ? ' ' : '';
    const inserted = lead + piece + tail;
    return { value: before + inserted + after, caret: before.length + lead.length + piece.length };
}
