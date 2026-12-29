'use client';

import { useEffect, useRef, type Ref } from 'react';
import { WAVE_FLOOR, type VoiceState } from './voice';

const BARS = 23;
/** Новый столбик справа — с таким шагом; остальные сдвигаются влево. */
const STEP_MS = 80;

const clock = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Значки рисованные, 16×16, как в образце (reference/voice-capsule.html).
const MIC = (
    <svg className="voice__i voice__i--mic" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="6" y="2" width="4" height="7.6" rx="2" /><path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0" /><path d="M8 12v2" />
    </svg>
);
const STOP = (
    <svg className="voice__i voice__i--stop" viewBox="0 0 16 16" width="16" height="16">
        <rect x="3.5" y="3.5" width="9" height="9" rx="2" fill="currentColor" />
    </svg>
);
const KEY = (
    <svg className="voice__i voice__i--key" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 4h3.6l4.8 8H14M9.6 4H14" />
    </svg>
);

type Props = {
    state: VoiceState;
    byKey: boolean;
    startedAt: number;
    level: () => number;
    onClick: () => void;
    buttonRef: Ref<HTMLButtonElement>;
};

/**
 * Кнопка голосового ответа (design.md, «Голосовой ответ»): круг в покое, капсула с волной и временем в записи,
 * пять точек с рябью в обработке. Столбики и время двигаются мимо React — прямо в DOM, раз в STEP_MS.
 */
export function VoiceButton({ state, byKey, startedAt, level, onClick, buttonRef }: Props) {
    const bars = useRef<HTMLSpanElement>(null);
    const time = useRef<HTMLSpanElement>(null);
    // Высоты столбиков слева направо; последний — самый свежий.
    const past = useRef<number[]>(Array(BARS).fill(WAVE_FLOOR));

    // Новая запись — волна с нуля.
    useEffect(() => {
        if (state !== 'recording') return;
        past.current.fill(WAVE_FLOOR);
        if (time.current) time.current.textContent = '0:00';
    }, [state, startedAt]);

    useEffect(() => {
        if (state === 'idle') return;
        const calm = matchMedia('(prefers-reduced-motion: reduce)');
        const list = [...(bars.current?.children ?? [])] as HTMLElement[];
        let last = 0;
        let raf = requestAnimationFrame(function frame(now) {
            raf = requestAnimationFrame(frame);
            if (now - last < STEP_MS) return;
            last = now;
            if (state === 'recording') {
                past.current.push(Math.max(WAVE_FLOOR, level()));
                past.current.shift();
                if (time.current) time.current.textContent = clock(Date.now() - startedAt);
            }
            // Запись — громкость; обработка — рябь бегущей синусоиды. Без движения — точки.
            list.forEach((b, i) => {
                const v = calm.matches ? WAVE_FLOOR
                    : state === 'recording' ? past.current[i]
                    : WAVE_FLOOR + 0.38 * Math.max(0, Math.sin((now / 1000) * 6 - i * 0.8));
                b.style.transform = `scaleY(${v.toFixed(3)})`;
            });
        });
        return () => cancelAnimationFrame(raf);
    }, [state, startedAt, level]);

    // Обработку и ожидание доступа показывает одно и то же: пять точек.
    const look = state === 'asking' ? 'wait' : state === 'recognizing' ? 'wait' : state === 'recording' ? 'rec' : 'idle';
    const label = state === 'recording' ? (byKey ? 'Идёт запись — отпусти правый ⌥' : 'Остановить запись')
        : state === 'idle' ? 'Ответить голосом' : 'Распознаю…';
    return (
        <span className="voice" data-state={look} data-key={byKey || undefined}>
            <span className="voice__tip" aria-hidden="true">Нажми или удерживай <b>правый ⌥</b></span>
            <button ref={buttonRef} type="button" className="voice__btn" onClick={onClick}
                disabled={look === 'wait'} aria-label={label} aria-pressed={state === 'recording'}>
                <span className="voice__icon" aria-hidden="true">{MIC}{STOP}{KEY}</span>
                <span className="voice__wave" aria-hidden="true">
                    <span className="voice__bars" ref={bars}>
                        {Array.from({ length: BARS }, (_, i) => <i key={i} />)}
                    </span>
                </span>
                <span className="voice__time mono" ref={time} aria-hidden="true">0:00</span>
            </button>
        </span>
    );
}
