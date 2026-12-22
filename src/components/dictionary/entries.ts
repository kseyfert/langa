'use client';

import { useSyncExternalStore } from 'react';
import type { Entry } from '@/server/dictionary/types';

// Записи словарика на клиенте — общие для виджета и вкладки (dictionary-spec.md §10): правка, удаление
// и новая запись сразу видны и там, и там. Базовые списки приходят с сервера (последние записи — в
// layout, все — на вкладке); здесь — только то, что изменилось с тех пор, поверх них. Пока изменений нет,
// снимок пустой и на сервере, и на клиенте — разметка при загрузке совпадает.

/** Сколько висит «Удалено: … Вернуть», прежде чем запрос уйдёт. */
export const UNDO_MS = 6000;

type State = {
    /** Записи, сохранённые после загрузки страницы (из виджета). */
    added: Entry[];
    /** Записи с новым переводом. */
    changed: ReadonlyMap<number, Entry>;
    /** Удалённые, но ещё можно вернуть (запрос не ушёл) — с самой записью для строки «Удалено». */
    gone: ReadonlyMap<number, Entry>;
    /** Запрос на удаление ушёл или уже выполнен: записи нет нигде. */
    removed: ReadonlySet<number>;
    /** Удаление не удалось: запись вернулась, с текстом ошибки. */
    failed: ReadonlyMap<number, string>;
};

const EMPTY: State = { added: [], changed: new Map(), gone: new Map(), removed: new Set(), failed: new Map() };
let state = EMPTY;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

const set = (next: Partial<State>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
};
const without = <K, V>(m: ReadonlyMap<K, V>, k: K) => {
    const n = new Map(m);
    n.delete(k);
    return n;
};

const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
};

export function useEntries(): State {
    return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}

/** Запись сейчас: с новым переводом; удалённая (или ждёт удаления) — null. */
export function current(e: Entry, s: State): Entry | null {
    if (s.gone.has(e.id) || s.removed.has(e.id)) return null;
    return s.changed.get(e.id) ?? e;
}

/** Базовый список с изменениями: новые записи, новые переводы, без удалённых. */
export function withChanges(base: Entry[], s: State): Entry[] {
    const ids = new Set(base.map((e) => e.id));
    return [...s.added.filter((e) => !ids.has(e.id)), ...base].flatMap((e) => current(e, s) ?? []);
}

/**
 * Запись сохранена (виджет). Если она ждёт удаления — удаление отменяется: то же слово добавили заново,
 * пока висела строка «Вернуть», и сервер вернул ту же запись.
 */
export function addEntry(e: Entry) {
    clearTimeout(timers.get(e.id));
    timers.delete(e.id);
    set({ added: [e, ...state.added.filter((x) => x.id !== e.id)], gone: without(state.gone, e.id), changed: without(state.changed, e.id) });
}

export function changeEntry(e: Entry) {
    set({ changed: new Map(state.changed).set(e.id, e), failed: without(state.failed, e.id) });
}

/** Удалить: запись сразу пропадает, запрос уходит через UNDO_MS или при уходе со страницы. */
export function removeEntry(e: Entry) {
    clearTimeout(timers.get(e.id));
    timers.set(e.id, setTimeout(() => send(e.id), UNDO_MS));
    set({ gone: new Map(state.gone).set(e.id, current(e, state) ?? e), failed: without(state.failed, e.id) });
}

/** «Вернуть»: запрос ещё не ушёл — просто не отправляется. */
export function undoRemove(id: number) {
    if (!timers.has(id)) return;
    clearTimeout(timers.get(id));
    timers.delete(id);
    set({ gone: without(state.gone, id) });
}

/** Отправить все ждущие удаления сейчас: уход со страницы. keepalive — запрос переживает закрытие вкладки. */
export function flushRemovals() {
    [...timers.keys()].forEach(send);
}

function send(id: number) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    // Строка «Вернуть» уходит вместе со временем: дальше запись удалена, пока сервер не скажет обратное.
    set({ gone: without(state.gone, id), removed: new Set(state.removed).add(id) });
    fetch(`/api/dictionary/entry/${id}`, { method: 'DELETE', keepalive: true })
        .then(async (res) => {
            if (res.ok) return;
            const data = await res.json().catch(() => null);
            throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
        })
        .catch((err: unknown) => {
            const removed = new Set(state.removed);
            removed.delete(id);
            const text = err instanceof TypeError ? 'Нет связи с сервером' : err instanceof Error ? err.message : String(err);
            set({ removed, failed: new Map(state.failed).set(id, `Не удалилось: ${text}`) });
        });
}

/**
 * Перезагрузка сразу после удаления: новая страница может собраться на сервере раньше, чем дойдёт
 * удаление, и запись вернулась бы. Поэтому удалённые при уходе id минуту помнятся в sessionStorage и
 * скрываются после загрузки.
 */
const LEFT_KEY = 'dict-removed';
const LEFT_MS = 60_000;

function leave() {
    const ids = [...timers.keys()];
    flushRemovals();
    if (!ids.length) return;
    try {
        const now = Date.now();
        const kept = (JSON.parse(sessionStorage.getItem(LEFT_KEY) ?? '[]') as [number, number][]).filter(([, at]) => now - at < LEFT_MS);
        sessionStorage.setItem(LEFT_KEY, JSON.stringify([...kept, ...ids.map((id) => [id, now])]));
    } catch { /* без sessionStorage запись просто может мелькнуть до следующей загрузки */ }
}

if (typeof window !== 'undefined') {
    // Закрытие и перезагрузка вкладки: ждущие удаления уходят сразу, не дожидаясь таймера.
    window.addEventListener('pagehide', leave);
    try {
        const now = Date.now();
        const left = (JSON.parse(sessionStorage.getItem(LEFT_KEY) ?? '[]') as [number, number][]).filter(([, at]) => now - at < LEFT_MS);
        if (left.length) state = { ...state, removed: new Set(left.map(([id]) => id)) };
    } catch { /* нет sessionStorage — нечего скрывать */ }
}
