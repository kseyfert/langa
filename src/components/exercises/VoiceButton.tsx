'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import type { VoiceState } from './voice';

const clock = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Кнопка микрофона у «Проверить»: нажал — запись (со счётчиком времени), ещё раз — стоп и распознавание. */
export function VoiceButton({ state, startedAt, onClick }: { state: VoiceState; startedAt: number; onClick: () => void }) {
    const [now, setNow] = useState(0);
    useEffect(() => {
        if (state !== 'recording') return;
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(t);
    }, [state]);

    const label = state === 'recording' ? 'Остановить запись'
        : state === 'recognizing' ? 'Распознаю…'
        : state === 'asking' ? 'Жду доступ к микрофону…'
        : 'Ответить голосом';
    return (
        <button type="button" className={`btn voice${state === 'recording' ? ' voice--on' : ''}`}
            onClick={onClick} disabled={state === 'asking' || state === 'recognizing'}
            title={label} aria-label={label} aria-pressed={state === 'recording'}>
            {state === 'recognizing' || state === 'asking'
                ? <span className="spinner" />
                : <Icon name={state === 'recording' ? 'stop' : 'mic'} />}
            {state === 'recording' && <span className="mono voice__time">{clock(now - startedAt)}</span>}
        </button>
    );
}
