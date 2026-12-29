'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';

/** Есть ли на сервере ключ распознавания (ELEVENLABS_API_KEY): нет — кнопки микрофона нет. Само значение ключа сюда не попадает. */
const VoiceKey = createContext(false);

export function VoiceProvider({ available, children }: { available: boolean; children: ReactNode }) {
    return <VoiceKey.Provider value={available}>{children}</VoiceKey.Provider>;
}

/**
 * Что задание знает о плеере сессии. inPlayer — задание в плеере (ему достаётся клавиша, когда фокуса нет
 * ни в одном задании). paused — пауза (ручная или автоматическая): запись останавливается, клавиша не
 * работает. hold — на время запроса доступа к микрофону: окно браузера с вопросом уводит фокус, и автопауза
 * сработала бы на нём. Вне плеера (строка юнита) паузы нет.
 */
export const PlayerState = createContext<{ inPlayer: boolean; paused: boolean; hold: (p: Promise<unknown>) => void }>({
    inPlayer: false,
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

/** asking — браузер спрашивает доступ или открывает микрофон: вид обработки, капсула ещё не раскрыта. */
export type VoiceState = 'idle' | 'asking' | 'recording' | 'recognizing';

/** Забытая запись не копится бесконечно: ответ на задание — это минута-две. */
const MAX_RECORD_MS = 3 * 60_000;
/** Клавишу отпустили быстрее — случайное касание, а не диктовка: запись отбрасывается. */
const MIN_HOLD_MS = 250;
/** Правый Option: ничего не печатает, keyup приходит надёжно. event.code — от раскладки не зависит. */
export const VOICE_KEY = 'AltRight';

// Шкала волны: тишина и громкая речь (дБ от полной шкалы), столбик в тишине — точка (design.md, «Голосовой ответ»).
const DB_MIN = -55;
const DB_MAX = -18;
export const WAVE_FLOOR = 0.12;

/** Ошибка getUserMedia → понятный текст. */
function micError(e: unknown): string {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Нет доступа к микрофону — разреши его в настройках сайта';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Микрофон не найден';
    if (name === 'NotReadableError') return 'Микрофон занят другой программой';
    return 'Не получилось включить микрофон';
}

// ---------- Клавиша: одна на страницу, задание выбирается в момент нажатия ----------

type KeyEntry = {
    contains: (n: Node | null) => boolean;
    inPlayer: boolean;
    /** Запись идёт (или открывается) клавишей — ей уходят отпускание, другие клавиши и уход из окна. */
    keyActive: () => boolean;
    down: () => void;
    up: () => void;
    other: () => void;
    blur: () => void;
};
const entries = new Set<KeyEntry>();

/** Клавиша — заданию с фокусом; фокуса ни в одном — заданию плеера; плеера нет — единственному открытому. */
function pick(): KeyEntry | null {
    const list = [...entries];
    const focused = document.activeElement;
    return list.find((e) => e.contains(focused)) ?? list.find((e) => e.inPlayer) ?? (list.length === 1 ? list[0] : null);
}
const active = () => [...entries].find((e) => e.keyActive()) ?? null;

function onKeyDown(e: KeyboardEvent) {
    if (e.code === VOICE_KEY) {
        const target = active() ?? pick();
        if (!target) return;
        // Option не печатает, но на Windows Alt открывает меню окна.
        e.preventDefault();
        if (!e.repeat) target.down();
        return;
    }
    // ⌥ + другая клавиша (⌥←) — сочетание, а не диктовка: запись отбрасывается, само сочетание не трогаем.
    active()?.other();
}
function onKeyUp(e: KeyboardEvent) {
    if (e.code !== VOICE_KEY) return;
    const target = active();
    if (!target) return;
    e.preventDefault();
    target.up();
}
// Ушёл из окна с зажатой клавишей — keyup не придёт.
const onBlur = () => active()?.blur();

function register(entry: KeyEntry) {
    if (entries.size === 0) {
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
    }
    entries.add(entry);
    return () => {
        entries.delete(entry);
        if (entries.size > 0) return;
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
    };
}

// ---------- Запись ----------

type Options = {
    /** Распознанный текст. */
    onText: (text: string) => void;
    /** Фокус в поле ответа — после каждой остановки. */
    focusField: () => void;
    /** Форма ответа на месте и кнопка показана: иначе клавиша не работает. */
    enabled: boolean;
    /** Корень задания и кнопка (она может быть вынесена порталом): фокус в них — клавиша этому заданию. */
    root: RefObject<HTMLElement | null>;
    button: RefObject<HTMLElement | null>;
};

/**
 * Запись ответа и распознавание. Мышью: click — начать или остановить. Клавишей: запись, пока зажат
 * правый ⌥ (правила — exercise-spec.md §8). Текст приходит в onText. Компонент снят (задание сменилось,
 * плеер закрыт) — запись прекращается, микрофон освобождается, поздний ответ распознавания отбрасывается.
 * level() — громкость микрофона 0..1 для волны: AnalyserNode на том же потоке, что пишет MediaRecorder.
 */
export function useVoice({ onText, focusField, enabled, root, button }: Options) {
    const { inPlayer, paused, hold } = useContext(PlayerState);
    const [state, setStateRaw] = useState<VoiceState>('idle');
    const [byKey, setByKey] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [startedAt, setStartedAt] = useState(0);
    // Обработчикам клавиш нужно текущее состояние, а не то, что было при подписке.
    const stateRef = useRef<VoiceState>('idle');
    const byKeyRef = useRef(false);
    const setState = (s: VoiceState) => { stateRef.current = s; setStateRaw(s); };
    const recorder = useRef<MediaRecorder | null>(null);
    const stream = useRef<MediaStream | null>(null);
    const audio = useRef<{ ctx: AudioContext; analyser: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null>(null);
    const request = useRef<AbortController | null>(null);
    // Номер попытки: ответ getUserMedia для отменённой записи уже никому не нужен.
    const run = useRef(0);
    const keyAt = useRef(0);
    const alive = useRef(true);
    const latest = useRef({ onText, focusField, paused });
    useEffect(() => { latest.current = { onText, focusField, paused }; });

    /** Микрофон и анализатор — вместе: индикатор записи в браузере гаснет сразу. */
    const release = useCallback(() => {
        stream.current?.getTracks().forEach((t) => t.stop());
        stream.current = null;
        audio.current?.ctx.close().catch(() => {});
        audio.current = null;
    }, []);

    const recognize = useCallback(async (blob: Blob) => {
        if (!alive.current) return;
        if (blob.size === 0) return setState('idle');
        setState('recognizing');
        const ctrl = new AbortController();
        request.current = ctrl;
        try {
            const res = await fetch('/api/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': blob.type || 'audio/webm' },
                body: blob,
                signal: ctrl.signal,
            });
            const data = await res.json().catch(() => null);
            if (!alive.current) return;
            if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
            const text = typeof data?.text === 'string' ? data.text : '';
            if (!text.trim()) setError('Ничего не расслышал — попробуй ещё раз');
            else latest.current.onText(text);
        } catch (e) {
            if (!alive.current || ctrl.signal.aborted) return;
            setError(e instanceof TypeError ? 'Нет связи с сервером' : (e as Error).message);
        } finally {
            if (alive.current) setState('idle');
        }
    }, []);

    /** Остановить и распознать сказанное. */
    const finish = useCallback(() => {
        const r = recorder.current;
        if (!r || r.state === 'inactive') return;
        r.stop();
        latest.current.focusField();
    }, []);

    /** Отбросить: в распознавание ничего не уходит. */
    const cancel = useCallback(() => {
        run.current += 1;
        const r = recorder.current;
        if (r) { r.onstop = null; if (r.state !== 'inactive') r.stop(); }
        recorder.current = null;
        release();
        byKeyRef.current = false;
        if (alive.current) { setState('idle'); latest.current.focusField(); }
    }, [release]);

    const begin = useCallback(async (key: boolean) => {
        const me = ++run.current;
        setError(null);
        byKeyRef.current = key;
        setByKey(key);
        setState('asking');
        const ask = navigator.mediaDevices.getUserMedia({ audio: true });
        hold(ask);
        let s: MediaStream;
        try {
            s = await ask;
        } catch (e) {
            if (alive.current && me === run.current) { setError(micError(e)); setState('idle'); byKeyRef.current = false; }
            return;
        }
        // Пока открывался микрофон, запись отменили (отпустил клавишу, закрыл задание) — сразу отпускаем.
        if (!alive.current || me !== run.current) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        // Волна — от того же потока, что пишется. К колонкам анализатор не подключён: себя не слышно.
        const ctx = new AudioContext();
        ctx.resume().catch(() => {});
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        audio.current = { ctx, analyser, buf: new Float32Array(analyser.fftSize) };
        const r = new MediaRecorder(s);
        const chunks: Blob[] = [];
        r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        r.onstop = () => {
            release();
            recorder.current = null;
            byKeyRef.current = false;
            recognize(new Blob(chunks, { type: r.mimeType }));
        };
        recorder.current = r;
        r.start();
        setStartedAt(Date.now());
        setState('recording');
    }, [hold, recognize, release]);

    /** Громкость последних ~20 мс: RMS в децибелах, растянутый на 0..1. */
    const level = useCallback(() => {
        const a = audio.current;
        if (!a) return 0;
        a.analyser.getFloatTimeDomainData(a.buf);
        let sum = 0;
        for (const x of a.buf) sum += x * x;
        const db = 20 * Math.log10(Math.sqrt(sum / a.buf.length) || 1e-6);
        return Math.max(0, Math.min(1, (db - DB_MIN) / (DB_MAX - DB_MIN)));
    }, []);

    // Мышь: в покое — начать; запись мышью — остановить; запись клавишей мышь не трогает.
    const click = () => {
        if (stateRef.current === 'idle') begin(false);
        else if (stateRef.current === 'recording' && !byKeyRef.current) finish();
    };

    // Клавиша. Подписка — пока форма на месте; обработчики читают текущее через ref.
    useEffect(() => {
        if (!enabled) return;
        const keyBusy = () => byKeyRef.current && (stateRef.current === 'asking' || stateRef.current === 'recording');
        return register({
            contains: (n) => !!n && (!!root.current?.contains(n) || !!button.current?.contains(n)),
            inPlayer,
            keyActive: keyBusy,
            down: () => {
                // Повторы и нажатия в обработке — мимо; запись мышью клавиша не трогает; на паузе — ничего.
                if (stateRef.current !== 'idle' || latest.current.paused) return;
                keyAt.current = Date.now();
                begin(true);
            },
            up: () => {
                // Отпустил, пока открывался микрофон, или слишком быстро — записи нет.
                if (stateRef.current === 'asking' || Date.now() - keyAt.current < MIN_HOLD_MS) cancel();
                else finish();
            },
            other: () => cancel(),
            blur: () => (stateRef.current === 'asking' ? cancel() : finish()),
        });
    }, [enabled, inPlayer, root, button, begin, cancel, finish]);

    // Пауза плеера: запись останавливается (сказанное распознаётся), открытие микрофона отменяется.
    useEffect(() => {
        if (!paused) return;
        if (stateRef.current === 'asking') cancel();
        else finish();
    }, [paused, cancel, finish]);

    useEffect(() => {
        if (state !== 'recording') return;
        const t = setTimeout(finish, MAX_RECORD_MS);
        return () => clearTimeout(t);
    }, [state, finish]);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            run.current += 1;
            const r = recorder.current;
            if (r) { r.onstop = null; if (r.state !== 'inactive') r.stop(); }
            recorder.current = null;
            release();
            request.current?.abort();
        };
    }, [release]);

    return { state, byKey, error, startedAt, level, click };
}
