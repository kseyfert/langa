'use client';

import { useEffect, useRef, useState } from 'react';

// Язычок у выделения (SelectionTab) отправляет текст в переводчик или словарик (translator-spec.md §2,
// dictionary-spec.md §9, общее — translator-spec.md «Язычок у выделения»). Событие на window: виджеты
// и язычок друг друга не импортируют, как и панели (panel.ts).

export type WidgetId = 'translator' | 'dict';
const EVENT = 'widget-send';

/** Переносы и лишние пробелы схлопываются: в поле встаёт одна строка. */
export const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

export function sendTo(to: WidgetId, text: string) {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { to, text: tidy(text) } }));
}

/** Текст для этого виджета — в onText (свежий замыкатель каждого рендера). */
export function useReceive(id: WidgetId, onText: (text: string) => void) {
    const cb = useRef(onText);
    useEffect(() => { cb.current = onText; });
    useEffect(() => {
        const on = (e: Event) => {
            const { to, text } = (e as CustomEvent<{ to: WidgetId; text: string }>).detail;
            if (to === id && text) cb.current(text);
        };
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, [id]);
}

/** Язычок и окна виджетов: нажатие мыши по ним окно не гасит. */
export const KEEPS_LIT = '[data-widget], [data-sel-tab]';

/**
 * Окно, куда ушёл текст, непрозрачно до следующего нажатия мыши вне окон и язычка (иначе прозрачность
 * покоя спрятала бы только что пришедший перевод). lit(true) — подсветить.
 */
export function useLit(): [boolean, (v: boolean) => void] {
    const [lit, setLit] = useState(false);
    useEffect(() => {
        if (!lit) return;
        const down = (e: MouseEvent) => {
            if (!(e.target instanceof Element && e.target.closest(KEEPS_LIT))) setLit(false);
        };
        document.addEventListener('mousedown', down, true);
        return () => document.removeEventListener('mousedown', down, true);
    }, [lit]);
    return [lit, setLit];
}

/** Виджет сейчас свёрнут в круглую кнопку (узкий режим): тогда текст открывает его панель. */
export const folded = (fab: HTMLElement | null) => !!fab && getComputedStyle(fab).display !== 'none';
