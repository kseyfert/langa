'use client';

import { useSyncExternalStore } from 'react';

// Звук словарика (dictionary-spec.md, «Интерфейс»): одновременно играет что-то одно. Кнопка звука —
// плей и пауза: повторное нажатие продолжает с места паузы, в конце кнопка снова «плей». Новый звук
// останавливает прежний и видео YouGlish; запуск видео останавливает звук.

type State = { url: string | null; playing: boolean; bad: ReadonlySet<string> };

let audio: HTMLAudioElement | null = null;
let state: State = { url: null, playing: false, bad: new Set() };
const listeners = new Set<() => void>();
const videos = new Set<() => void>();

const set = (next: Partial<State>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
};

function pauseVideos() {
    videos.forEach((pause) => pause());
}

/** Плей или пауза звука url. */
export function toggleSound(url: string) {
    if (audio && state.url === url) {
        if (!audio.paused) return audio.pause();
        pauseVideos();
        void audio.play().catch(() => set({ playing: false }));
        return;
    }
    stopSound();
    pauseVideos();
    const a = new Audio(url);
    audio = a;
    a.onplay = () => audio === a && set({ playing: true });
    a.onpause = () => audio === a && set({ playing: false });
    // В конце — снова «плей»; следующее нажатие играет с начала.
    a.onended = () => audio === a && set({ playing: false });
    a.onerror = () => {
        if (audio !== a) return;
        audio = null;
        set({ url: null, playing: false, bad: new Set(state.bad).add(url) });
    };
    set({ url, playing: false });
    void a.play().catch(() => audio === a && set({ playing: false }));
}

export function stopSound() {
    audio?.pause();
    audio = null;
    if (state.url) set({ url: null, playing: false });
}

/** Смена карточки и уход с неё: тишина — и звук, и видео. */
export function stopAll() {
    stopSound();
    pauseVideos();
}

/** Видео YouGlish: его пауза — для нового звука; запуск видео — onVideoPlay. Возвращает отписку. */
export function registerVideo(pause: () => void) {
    videos.add(pause);
    return () => { videos.delete(pause); };
}

export function onVideoPlay() {
    stopSound();
}

const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
};

/** Что с этим звуком: играет, не играет или не грузится. */
export function useSound(url: string): 'playing' | 'idle' | 'bad' {
    return useSyncExternalStore(
        subscribe,
        () => (state.bad.has(url) ? 'bad' : state.url === url && state.playing ? 'playing' : 'idle'),
        () => 'idle',
    );
}
