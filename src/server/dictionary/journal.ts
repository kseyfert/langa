import { DEFAULTS } from '../learner/model';
import { placeAll, type Span } from './locate';
import { tokenKey } from './normalize';
import type { Entry, EntryType } from './types';

// Вкладка «Словарик» (dictionary-spec.md §10): цвет по типу, день записи, журнал. Без server-only:
// виджет и вкладка считают это на клиенте, тесты — без Next.

/** Цвет маркера — по типу записи: признаки, предметы, действия, выражения (tokens.css, --mark-*). */
export type MarkKind = 'quality' | 'thing' | 'action' | 'phrase';

const KIND: Record<EntryType, MarkKind> = {
    adjective: 'quality',
    adverb: 'quality',
    noun: 'thing',
    verb: 'action',
    phrasal_verb: 'action',
    idiom: 'phrase',
    collocation: 'phrase',
    phrase: 'phrase',
    other: 'phrase',
};
export const markOf = (type: EntryType): MarkKind => KIND[type];

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * День записи — как в остальной langa: по часовому поясу сервера, ночь до DAY_START_HOUR — ещё
 * вчерашний день. Строкой YYYY-MM-DD: клиент её только сравнивает и подписывает, без своего пояса.
 */
export function entryDay(at: Date | number): string {
    const d = new Date(+at - DEFAULTS.DAY_START_HOUR * 3_600_000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

/** «22 дек»; не этого года — «22 дек 2025». */
export function dayLabel(day: string, today: string): string {
    const [y, m, d] = day.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`}`;
}

/** Блок журнала: записи одного дня с одним вводом. phrase — показывать ли ввод над словами. */
export type JournalBlock = { source: string; entries: Entry[]; spans: Map<number, Span>; phrase: boolean };
export type JournalDay = { day: string; blocks: JournalBlock[] };

/**
 * Журнал: дни новые сверху; в дне — блок на каждый ввод (source_text), блоки — по самой новой записи.
 * Слова блока — в порядке фразы, не найденные во фразе — после. Ввод совпадает с токенами (слово
 * сохранено само по себе) — фраза не показывается, только строки слов.
 */
export function journal(entries: Entry[]): JournalDay[] {
    const sorted = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    const days: JournalDay[] = [];
    const blocks = new Map<string, JournalBlock>();
    for (const e of sorted) {
        let day = days.at(-1);
        if (day?.day !== e.day) days.push((day = { day: e.day, blocks: [] }));
        const key = `${e.day}\u0000${e.sourceText}`;
        let block = blocks.get(key);
        if (!block) {
            block = { source: e.sourceText, entries: [], spans: new Map(), phrase: false };
            blocks.set(key, block);
            day.blocks.push(block);
        }
        block.entries.push(e);
    }
    for (const b of blocks.values()) {
        // Значения одного токена (record: запись, записывать) — одно место во фразе.
        const byToken = new Map<string, Entry[]>();
        for (const e of b.entries) byToken.set(tokenKey(e.token), [...(byToken.get(tokenKey(e.token)) ?? []), e]);
        const places = placeAll(b.source, [...byToken.entries()].map(([key, list]) => ({ key, token: list[0].token })));
        for (const [key, list] of byToken) {
            const span = places.get(key);
            if (span) list.forEach((e) => b.spans.set(e.id, span));
        }
        b.phrase = b.entries.some((e) => tokenKey(e.token) !== tokenKey(b.source));
        b.entries.sort((x, y) => (b.spans.get(x.id)?.[0] ?? Infinity) - (b.spans.get(y.id)?.[0] ?? Infinity) || x.id - y.id);
    }
    return days;
}

/** Вид вкладки — в cookie: сервер сразу отдаёт выбранный, без прыжка после загрузки. В базу не пишется. */
export const TAB_VIEWS = ['table', 'journal', 'cards'] as const;
export type TabView = (typeof TAB_VIEWS)[number];
export const VIEW_COOKIE = 'dict-view';
export const tabViewOf = (v: string | undefined): TabView => (TAB_VIEWS as readonly string[]).includes(v ?? '') ? (v as TabView) : 'table';

/** Число записей словами: 1 запись, 3 записи, 14 записей. */
export function entriesWord(n: number): string {
    const d = n % 10, h = n % 100;
    return d === 1 && h !== 11 ? 'запись' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'записи' : 'записей';
}
