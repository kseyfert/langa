'use client';

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Icon } from '@/components/Icon';
import { sendTo, tidy, type WidgetId } from './send';
import './SelectionTab.css';

// Язычок у выделения (design.md, «Язычок у выделения»; поведение — translator-spec.md): выделение
// продолжается вниз вкладкой с «Перевести» и «В словарик». Только для мыши. Следит за самим выделением:
// виден, пока оно есть, и стоит у текста при прокрутке, изменении окна и сдвиге страницы.

/** Где выделение не наше: поля ввода, окна виджетов, сам язычок. */
const FOREIGN = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-widget], [data-sel-tab]';

const inside = (n: Node | null) => {
    const el = n && (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement);
    return !!el?.closest(FOREIGN);
};

/** Текст выделения, если язычок к нему нужен; иначе null. */
function selected(): { text: string; range: Range } | null {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    if (inside(sel.anchorNode) || inside(sel.focusNode) || document.activeElement?.matches(FOREIGN)) return null;
    const text = tidy(sel.toString());
    return text ? { text, range: sel.getRangeAt(0) } : null;
}

type Line = { left: number; right: number; top: number; bottom: number };

/**
 * Строка выделения целиком по высоте строки (line-height), а не по буквам: язычок встаёт вплотную к
 * закрашенной полосе, без щели.
 */
function lineOf(r: DOMRect, tab: HTMLElement): Line {
    const el = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => !tab.contains(e));
    const lh = el ? parseFloat(getComputedStyle(el).lineHeight) : NaN;
    const h = Math.max(Number.isFinite(lh) ? lh : 0, r.height);
    const mid = (r.top + r.bottom) / 2;
    return { left: r.left, right: r.right, top: mid - h / 2, bottom: mid + h / 2 };
}

/**
 * Текст под слоем (пауза плеера, `data-veil`) — язычок размывается так же: сам он над страницей, и слой
 * его не накрывает. Смотрим, что лежит сверху в середине строки.
 */
function veiled(r: DOMRect, tab: HTMLElement) {
    const el = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => !tab.contains(e));
    return !!el?.closest('[data-veil]');
}

/** Место язычка в окне: под последней строкой у её правого края, снизу нет места — над первой. */
function place(range: Range, tab: HTMLElement) {
    // Ширина 1 и меньше — пустые прямоугольники на стыках блоков (тройной клик захватывает начало следующего).
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 0);
    if (!rects.length) return null;
    const w = tab.offsetWidth, h = tab.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let line = lineOf(rects[rects.length - 1], tab);
    let above = false;
    if (line.bottom + h > vh) {
        line = lineOf(rects[0], tab);
        above = true;
    }
    const x = Math.min(Math.max(line.right - w, 0), vw - w);
    const veil = veiled(rects[rects.length - 1], tab);
    return { x, y: above ? line.top - h : line.bottom, above, slim: line.right - line.left < w, veil };
}

export function SelectionTab() {
    const [mouse, setMouse] = useState(false);
    const [text, setText] = useState<string | null>(null);
    const tab = useRef<HTMLDivElement>(null);

    // Только где есть мышь: на сенсорном экране у выделения свои кнопки системы.
    useEffect(() => {
        const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
        const on = () => setMouse(mq.matches);
        on();
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);

    // Появляется, когда мышь отпущена после выделения (и двойным, и тройным кликом); пропадает вместе с
    // выделением или когда оно стало другим (новое покажется при отпускании мыши).
    useEffect(() => {
        if (!mouse) return;
        let t = 0;
        const up = (e: globalThis.MouseEvent) => {
            if (e.button !== 0 || (e.target instanceof Element && e.target.closest('[data-sel-tab]'))) return;
            clearTimeout(t);
            // Выделение двойного и тройного клика встаёт после mouseup — проверка следующей задачей.
            t = window.setTimeout(() => setText(selected()?.text ?? null));
        };
        const change = () => setText((now) => (now !== null && selected()?.text === now ? now : null));
        document.addEventListener('mouseup', up);
        document.addEventListener('selectionchange', change);
        return () => {
            clearTimeout(t);
            document.removeEventListener('mouseup', up);
            document.removeEventListener('selectionchange', change);
        };
    }, [mouse]);

    // Место — каждый кадр, пока виден: прокрутка (и внутри блоков), окно, сдвиг содержимого. Стиль
    // меняется напрямую, без перерисовки React; первый раз — до отрисовки, чтобы язычок не мигнул в углу.
    useLayoutEffect(() => {
        if (text === null) return;
        let frame = 0;
        const tick = () => {
            const el = tab.current;
            const s = selected();
            if (el && s) {
                const p = place(s.range, el);
                el.style.visibility = p ? '' : 'hidden';
                if (p) {
                    el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
                    el.classList.toggle('sel-tab--above', p.above);
                    el.classList.toggle('sel-tab--slim', p.slim);
                    el.classList.toggle('sel-tab--veiled', p.veil);
                }
            }
            frame = requestAnimationFrame(tick);
        };
        tick();
        return () => cancelAnimationFrame(frame);
    }, [text]);

    if (!mouse || text === null) return null;
    const send = (to: WidgetId) => () => sendTo(to, text);
    // mousedown без действия по умолчанию: нажатие не снимает выделение и не забирает фокус.
    const keep = (e: MouseEvent) => e.preventDefault();
    return (
        <div ref={tab} key={text} className="sel-tab" data-sel-tab role="group" aria-label="Выделенный текст" onMouseDown={keep}>
            <button type="button" className="sel-tab__btn" tabIndex={-1} title="Перевести" aria-label="Перевести" onClick={send('translator')}>
                <Icon name="swap" />
            </button>
            <button type="button" className="sel-tab__btn" tabIndex={-1} title="В словарик" aria-label="В словарик" onClick={send('dict')}>
                <Icon name="book" />
            </button>
        </div>
    );
}
