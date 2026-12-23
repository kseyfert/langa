'use client';

import { useEffect, useRef } from 'react';

// Панели узкого режима (словарик и переводчик открываются круглыми кнопками): открыта только одна.
// Открывшаяся сообщает о себе, остальные закрываются. Событие на window, а не общее состояние:
// виджеты живут сами по себе, и связь между ними — только эта.

const EVENT = 'widget-panel-open';

/** Пока панель открыта, открывшаяся другая закрывает её через onOther (без возврата фокуса на кнопку). */
export function usePanel(id: string, open: boolean, onOther: () => void) {
    const other = useRef(onOther);
    useEffect(() => { other.current = onOther; });
    useEffect(() => {
        if (!open) return;
        window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
        const on = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) other.current(); };
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, [open, id]);
}
