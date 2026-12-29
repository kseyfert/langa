'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

/** Есть ли на сервере ключ распознавания (ELEVENLABS_API_KEY): нет — кнопки микрофона нет. Само значение ключа сюда не попадает. */
const VoiceKey = createContext(false);

export function VoiceProvider({ available, children }: { available: boolean; children: ReactNode }) {
    return <VoiceKey.Provider value={available}>{children}</VoiceKey.Provider>;
}

/**
 * Что задание знает о плеере сессии. paused — пауза (ручная или автоматическая): запись останавливается.
 * hold — на время запроса доступа к микрофону: окно браузера с вопросом уводит фокус, и автопауза
 * сработала бы на нём. Вне плеера (строка юнита) паузы нет.
 */
export const PlayerState = createContext<{ paused: boolean; hold: (p: Promise<unknown>) => void }>({
    paused: false,
    hold: () => {},
});

const noop = () => () => {};
// API микрофона есть только в защищённом контексте (HTTPS или localhost). На сервере — нет: кнопка не мелькнёт.
const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/** Кнопку показывать: и ключ на сервере, и микрофон в браузере. */
export const useVoiceAvailable = () => {
    const key = useContext(VoiceKey);
    const mic = useSyncExternalStore(noop, canRecord, () => false);
    return key && mic;
};

export type VoiceState = 'idle' | 'asking' | 'recording' | 'recognizing';

/** Забытая запись не копится бесконечно: ответ на задание — это минута-две. */
const MAX_RECORD_MS = 3 * 60_000;

/** Ошибка getUserMedia → понятный текст. */
function micError(e: unknown): string {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Нет доступа к микрофону — разреши его в настройках сайта';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Микрофон не найден';
    if (name === 'NotReadableError') return 'Микрофон занят другой программой';
    return 'Не получилось включить микрофон';
}

/**
 * Запись ответа и распознавание: toggle — начать или остановить. Текст приходит в onText.
 * Компонент снят (задание сменилось, плеер закрыт) — запись прекращается, микрофон освобождается,
 * поздний ответ распознавания отбрасывается.
 */
export function useVoice(onText: (text: string) => void) {
    const { paused, hold } = useContext(PlayerState);
    const [state, setState] = useState<VoiceState>('idle');
    const [error, setError] = useState<string | null>(null);
    const [startedAt, setStartedAt] = useState(0);
    const recorder = useRef<MediaRecorder | null>(null);
    const stream = useRef<MediaStream | null>(null);
    const request = useRef<AbortController | null>(null);
    const alive = useRef(true);
    const textRef = useRef(onText);
    useEffect(() => { textRef.current = onText; });

    const release = () => {
        stream.current?.getTracks().forEach((t) => t.stop());
        stream.current = null;
    };

    const recognize = useCallback(async (audio: Blob) => {
        if (!alive.current) return;
        if (audio.size === 0) return setState('idle');
        setState('recognizing');
        const ctrl = new AbortController();
        request.current = ctrl;
        try {
            const res = await fetch('/api/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': audio.type || 'audio/webm' },
                body: audio,
                signal: ctrl.signal,
            });
            const data = await res.json().catch(() => null);
            if (!alive.current) return;
            if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
            const text = typeof data?.text === 'string' ? data.text : '';
            if (!text.trim()) setError('Ничего не расслышал — попробуй ещё раз');
            else textRef.current(text);
        } catch (e) {
            if (!alive.current || ctrl.signal.aborted) return;
            setError(e instanceof TypeError ? 'Нет связи с сервером' : (e as Error).message);
        } finally {
            if (alive.current) setState('idle');
        }
    }, []);

    const stop = useCallback(() => {
        const r = recorder.current;
        if (r && r.state !== 'inactive') r.stop();
    }, []);

    const start = useCallback(async () => {
        setError(null);
        setState('asking');
        const ask = navigator.mediaDevices.getUserMedia({ audio: true });
        hold(ask);
        let s: MediaStream;
        try {
            s = await ask;
        } catch (e) {
            if (alive.current) { setError(micError(e)); setState('idle'); }
            return;
        }
        // Пока спрашивали доступ, задание закрыли — микрофон сразу отпускаем.
        if (!alive.current) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        const r = new MediaRecorder(s);
        const chunks: Blob[] = [];
        r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        r.onstop = () => {
            release();
            recorder.current = null;
            recognize(new Blob(chunks, { type: r.mimeType }));
        };
        recorder.current = r;
        r.start();
        setStartedAt(Date.now());
        setState('recording');
    }, [hold, recognize]);

    const toggle = () => {
        if (state === 'idle') start();
        else if (state === 'recording') stop();
    };

    // Пауза плеера останавливает запись; сказанное распознаётся как обычно.
    useEffect(() => { if (paused) stop(); }, [paused, stop]);

    useEffect(() => {
        if (state !== 'recording') return;
        const t = setTimeout(stop, MAX_RECORD_MS);
        return () => clearTimeout(t);
    }, [state, stop]);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            const r = recorder.current;
            if (r) { r.onstop = null; if (r.state !== 'inactive') r.stop(); }
            recorder.current = null;
            release();
            request.current?.abort();
        };
    }, []);

    return { state, error, startedAt, toggle, clearError: () => setError(null) };
}
