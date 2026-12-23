'use client';

import { useEffect, useLayoutEffect, useReducer, useRef, type RefObject } from 'react';

// Движение окон словарика и переводчика (design.md, «Словарик», «Переводчик»; вкладка словарика берёт
// usePresence): высота окна, уход содержимого и строк. Появление — в CSS через @starting-style под
// .widget--live: класс ставится после первой отрисовки, поэтому при загрузке страницы ничего не двигается.
// Действия анимацию не ждут: прерванная продолжается с текущего места.

export const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
/** Размер — 320 мс, цвет и прозрачность — 200 мс (те же числа — в widget.css). */
export const SIZE_MS = 320;
export const FADE_MS = 200;

const still = () => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Высота окна плавно идёт за содержимым, когда его меняет перерисовка (смена шага, пришедший ответ).
 * Прерванная — с текущей высоты. Рост от CSS (раскрытие YouGlish, появление строк) окно повторяет само:
 * последняя высота обновляется наблюдателем, и следующая перерисовка не прыгает от старой.
 */
export function useShellHeight(shell: RefObject<HTMLElement | null>, live: boolean) {
    const last = useRef(0);
    const anim = useRef<Animation | null>(null);

    useEffect(() => {
        const el = shell.current;
        if (!el) return;
        const ro = new ResizeObserver(() => { if (!anim.current) last.current = el.offsetHeight; });
        ro.observe(el);
        return () => ro.disconnect();
    }, [shell]);

    useLayoutEffect(() => {
        const el = shell.current;
        if (!el) return;
        let from = last.current;
        if (anim.current) {
            from = el.getBoundingClientRect().height;
            anim.current.cancel();
            anim.current = null;
        }
        const to = el.offsetHeight;
        last.current = to;
        if (!live || !from || Math.abs(from - to) < 2 || still()) return;
        const a = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: SIZE_MS, easing: EASE });
        anim.current = a;
        a.onfinish = () => {
            if (anim.current !== a) return;
            anim.current = null;
            last.current = el.offsetHeight;
        };
    });
}

/**
 * Уход содержимого: копия узла на его месте гаснет поверх нового. Копия — DOM, а не React: компоненты
 * внутри (YouGlish) не монтируются заново. Родитель узла — с position: relative.
 */
export function ghost(node: HTMLElement | null) {
    const parent = node?.parentElement;
    if (!node || !parent || still()) return;
    const g = node.cloneNode(true) as HTMLElement;
    g.querySelectorAll('iframe, audio, video').forEach((x) => x.remove());
    g.inert = true;
    g.setAttribute('aria-hidden', 'true');
    g.removeAttribute('id');
    Object.assign(g.style, {
        position: 'absolute', left: `${node.offsetLeft}px`, top: `${node.offsetTop}px`, width: `${node.offsetWidth}px`,
        margin: '0', pointerEvents: 'none', zIndex: '1',
    });
    parent.append(g);
    g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' }).onfinish = () => g.remove();
}

export type Shown<T> = { item: T; key: string; leaving: boolean };

/**
 * Список с уходом строк: убранная строка ещё SIZE_MS стоит на прежнем месте с leaving (в CSS —
 * сворачивается и гаснет), соседи сдвигаются плавно. Вернулась, пока уходила, — снова обычная.
 * animate={false} — убранные уходят сразу (поиск на вкладке: сотни строк за одно нажатие клавиши).
 */
export function usePresence<T>(items: T[], keyOf: (t: T) => string, animate = true): Shown<T>[] {
    const prev = useRef<(Shown<T> & { since: number })[]>([]);
    const [, bump] = useReducer((x: number) => x + 1, 0);
    const now = Date.now();
    const keys = new Set(items.map(keyOf));
    const next: (Shown<T> & { since: number })[] = items.map((item) => ({ item, key: keyOf(item), leaving: false, since: 0 }));
    prev.current.forEach((p, i) => {
        if (keys.has(p.key) || !animate) return;
        const since = p.leaving ? p.since : now;
        if (now - since >= SIZE_MS) return;
        next.splice(Math.min(i, next.length), 0, { ...p, leaving: true, since });
    });
    prev.current = next;
    const leaving = next.some((n) => n.leaving);
    useEffect(() => {
        if (!leaving) return;
        const t = setTimeout(bump, SIZE_MS);
        return () => clearTimeout(t);
    });
    return next;
}
