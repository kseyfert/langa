'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// Верх окон словарика и переводчика в боковых режимах (design.md, «Словарик», «Переводчик»): вровень с верхом
// плеера. Прокрутка вниз — окна доходят до отступа --s-4 от края окна и стоят; вверх — показался верх плеера,
// снова идут вровень с ним. Плеера на странице нет — та же высота, как будто он есть (ROOM в widget.css).
// Значение — переменная --widget-top у корня; пока скрипт не отработал, CSS берёт то же место по умолчанию.

/** Отметка плеера: верх окон равняется по ней. */
const ANCHOR = '[data-widget-anchor]';

export function WidgetTop() {
    const path = usePathname();

    useEffect(() => {
        const root = document.documentElement;
        let frame = 0;
        const update = () => {
            frame = 0;
            const css = getComputedStyle(root);
            const gap = parseFloat(css.getPropertyValue('--s-4'));
            const anchor = document.querySelector(ANCHOR);
            // Место верха плеера на странице; нет плеера — место по умолчанию из CSS.
            const at = anchor
                ? anchor.getBoundingClientRect().top + window.scrollY
                : parseFloat(css.getPropertyValue('--widget-room'));
            root.style.setProperty('--widget-top', `${Math.max(gap, at - window.scrollY)}px`);
        };
        const later = () => { if (!frame) frame = requestAnimationFrame(update); };
        update();
        window.addEventListener('scroll', later, { passive: true });
        window.addEventListener('resize', later);
        // Сдвиг страницы над плеером (перенос заголовка, подгрузка) — тоже пересчёт.
        const ro = new ResizeObserver(later);
        ro.observe(document.body);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('scroll', later);
            window.removeEventListener('resize', later);
            ro.disconnect();
        };
    }, [path]);

    return null;
}
