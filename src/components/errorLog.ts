// Журнал браузера для экрана ошибки: последние сообщения консоли и необработанные ошибки. Сервер клиентских
// ошибок не видит, поэтому без журнала по экрану «Страница не загрузилась» не понять, что сломалось.

export type LogEntry = { at: number; level: 'error' | 'warn' | 'uncaught' | 'rejection'; text: string };

const MAX_ENTRIES = 100;
// Один огромный объект не должен вытеснить из журнала всё остальное.
const MAX_TEXT = 4000;

const entries: LogEntry[] = [];
let installed = false;

function describe(value: unknown): string {
    if (value instanceof Error) {
        const head = `${value.name}: ${value.message}`;
        const digest = (value as { digest?: unknown }).digest;
        const stack = value.stack && value.stack.includes(value.message) ? value.stack : `${head}\n${value.stack ?? ''}`;
        return (digest ? `${stack.trim()}\ndigest: ${String(digest)}` : stack.trim()) || head;
    }
    if (typeof value === 'string') return value;
    try {
        return JSON.stringify(value) ?? String(value);
    } catch {
        return String(value);
    }
}

function push(level: LogEntry['level'], parts: unknown[]) {
    let text = parts.map(describe).join(' ');
    if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}…`;
    entries.push({ at: Date.now(), level, text });
    if (entries.length > MAX_ENTRIES) entries.shift();
}

export function installClientLog() {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    for (const level of ['error', 'warn'] as const) {
        const original = console[level].bind(console);
        console[level] = (...args: unknown[]) => {
            push(level, args);
            original(...args);
        };
    }
    window.addEventListener('error', (e) => {
        // Ошибка загрузки ресурса (скрипт, картинка) приходит без error — пишем, какой файл не загрузился.
        const target = e.target as { src?: string; href?: string } | null;
        if (!e.error && target && target !== (window as unknown) && (target.src || target.href)) {
            push('uncaught', [`Не загрузился ресурс: ${target.src || target.href}`]);
            return;
        }
        push('uncaught', [e.error ?? `${e.message} (${e.filename}:${e.lineno}:${e.colno})`]);
    }, true);
    window.addEventListener('unhandledrejection', (e) => push('rejection', [e.reason]));
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const clock = (t: number) => {
    const d = new Date(t);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
};

// Текст для копирования: сама ошибка, где и когда, затем журнал целиком.
export function errorReport(error: unknown): string {
    const lines = [
        `Страница: ${location.href}`,
        `Время: ${new Date().toString()}`,
        `Браузер: ${navigator.userAgent}`,
        '',
        'Ошибка:',
        describe(error),
        '',
        `Журнал (${entries.length}):`,
        ...entries.map((e) => `[${clock(e.at)}] ${e.level.padEnd(9)} ${e.text}`),
    ];
    return lines.join('\n');
}
