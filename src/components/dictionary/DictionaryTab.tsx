'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { dayLabel, entriesWord, journal, markOf, VIEW_COOKIE, type JournalBlock, type JournalDay, type TabView } from '@/server/dictionary/journal';
import type { Entry } from '@/server/dictionary/types';
import { CardView, entrySounds, markStyle, PlayIcon, TYPE_RU } from './CardView';
import { changeEntry, flushRemovals, removeEntry, undoRemove, useEntries, withChanges } from './entries';
import { SIZE_MS, usePresence } from '@/components/widget/motion';
import { stopAll, toggleSound, useSound } from './sound';
import './Dictionary.css';
import './DictionaryTab.css';

// Вкладка «Словарик» (dictionary-spec.md §10, design.md «Словарик»): все записи сразу, три вида, поиск на
// клиенте, правка перевода и удаление с «Вернуть». Поиск и открытая запись — общие для всех видов.
// Записи — с изменениями из виджета и этой вкладки поверх списка с сервера (entries.ts).

type Sort = 'date' | 'az';
/** Строка любого вида: запись или место удалённой («Удалено: … Вернуть»). */
type Item = { entry: Entry; gone: boolean };
type Edit = { id: number; text: string; saving: boolean; error: string | null };

const VIEWS: { key: TabView; label: string; icon: ReactNode }[] = [
    { key: 'table', label: 'Таблица', icon: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" /> },
    { key: 'journal', label: 'Журнал', icon: <><rect x="2.5" y="2.5" width="11" height="4.5" rx="1.5" /><rect x="2.5" y="9" width="11" height="4.5" rx="1.5" /></> },
    { key: 'cards', label: 'Карточки', icon: <><path d="M2.5 4h3M2.5 8h3M2.5 12h3" /><rect x="8" y="2.5" width="5.5" height="11" rx="1.5" /></> },
];

// Уже 700px вида «Карточки» нет (список и карточка рядом не помещаются) — вместо него таблица.
const NARROW = '(max-width: 699.98px)';
const subscribeNarrow = (l: () => void) => {
    const m = window.matchMedia(NARROW);
    m.addEventListener('change', l);
    return () => m.removeEventListener('change', l);
};
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches, () => false);

const byDate = (a: Entry, b: Entry) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id;
const byWord = (a: Entry, b: Entry) => a.token.localeCompare(b.token, 'en', { sensitivity: 'base' }) || byDate(a, b);

export function DictionaryTab({ entries, initialView, today }: { entries: Entry[]; initialView: TabView; today: string }) {
    const [view, setView] = useState(initialView);
    const [q, setQ] = useState('');
    const [openId, setOpenId] = useState<number | null>(null);
    const [sort, setSort] = useState<Sort>('date');
    const [edit, setEdit] = useState<Edit | null>(null);
    const [live, setLive] = useState(false);
    // Появление строк анимируется, кроме вставок от поиска и смены вида: там их сотни за раз.
    const [quiet, setQuiet] = useState(true);
    const changes = useEntries();
    const narrow = useNarrow();
    const shown: TabView = view === 'cards' && narrow ? 'table' : view;

    useEffect(() => setLive(true), []);
    useEffect(() => {
        if (!quiet) return;
        const f = requestAnimationFrame(() => requestAnimationFrame(() => setQuiet(false)));
        return () => cancelAnimationFrame(f);
    }, [quiet]);
    // Уход со страницы: звук стихает, ждущие удаления уходят сразу (закрытие вкладки — pagehide в entries.ts).
    useEffect(() => () => {
        stopAll();
        flushRemovals();
    }, []);

    const all = withChanges(entries, changes).sort(byDate);
    const needle = q.trim().toLowerCase();
    const hit = (e: Entry) => !needle || e.token.toLowerCase().includes(needle) || e.meaningRu.toLowerCase().includes(needle);
    const found = all.filter(hit);
    // Удалённые, пока можно вернуть, стоят на своём месте строкой «Удалено».
    const items: Item[] = [...found.map((entry) => ({ entry, gone: false })), ...[...changes.gone.values()].filter(hit).map((entry) => ({ entry, gone: true }))]
        .sort((a, b) => (shown === 'cards' || (shown === 'table' && sort === 'az') ? byWord : byDate)(a.entry, b.entry));

    const pickView = (v: TabView) => {
        if (v === view) return;
        stopAll();
        setQuiet(true);
        setView(v);
        document.cookie = `${VIEW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
    };
    const toggle = (id: number) => {
        stopAll();
        setEdit(null);
        setOpenId((o) => (o === id ? null : id));
    };
    const select = (id: number) => {
        if (id === openId) return;
        stopAll();
        setEdit(null);
        setOpenId(id);
    };
    const remove = (e: Entry) => {
        stopAll();
        setEdit(null);
        removeEntry(e);
    };

    const card = (e: Entry, from: boolean, title: boolean) => (
        <EntryCard entry={e} from={from} title={title} edit={edit?.id === e.id ? edit : null} setEdit={setEdit}
            error={changes.failed.get(e.id) ?? null} onRemove={() => remove(e)} />
    );

    let body: ReactNode;
    if (!all.length && !changes.gone.size) body = <p className="dtab__empty">Записей пока нет. Добавь первое слово в окне словарика.</p>;
    else if (!items.length) body = <p className="dtab__empty">Ничего не нашлось</p>;
    else if (shown === 'table') {
        body = <Table items={items} openId={openId} sort={sort} setSort={setSort} today={today} quiet={quiet} onToggle={toggle}
            failed={changes.failed} card={(e) => card(e, true, false)} />;
    } else if (shown === 'journal') {
        body = <Journal items={items} openId={openId} today={today} quiet={quiet} onToggle={toggle} failed={changes.failed} card={(e) => card(e, false, false)} />;
    } else {
        // Выбранную отфильтровал поиск (или её удалили) — показывается первая найденная.
        const cur = found.find((e) => e.id === openId) ?? found.slice().sort(byWord)[0] ?? null;
        body = <Cards items={items} cur={cur} today={today} quiet={quiet} onSelect={select} card={(e) => card(e, true, true)} />;
    }

    return (
        <div className={`dtab stack${live ? ' dtab--live' : ''}${quiet ? '' : ' dtab--anim'}`}>
            <div className="dtab__head">
                <h1>Словарик</h1>
                <p className="dtab__count mono">{needle ? `${found.length} из ${all.length}` : `${all.length} ${entriesWord(all.length)}`}</p>
            </div>
            <div className="dtab__tools">
                <div className="dtab-views" role="radiogroup" aria-label="Вид">
                    {VIEWS.map((v) => (
                        <button key={v.key} type="button" role="radio" aria-checked={shown === v.key}
                            className={`dtab-views__opt dtab-views__opt--${v.key}${shown === v.key ? ' dtab-views__opt--on' : ''}`}
                            onClick={() => pickView(v.key)}>
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{v.icon}</svg>
                            {v.label}
                        </button>
                    ))}
                </div>
                <input type="search" className="dtab__search" placeholder="Найти" aria-label="Найти слово или перевод" value={q}
                    onChange={(e) => { setQuiet(true); setQ(e.target.value); }} />
            </div>
            <div key={shown} className={`dtab__view dtab__view--${shown}`}>{body}</div>
        </div>
    );
}

/** Удалённая запись на своём месте, пока можно вернуть. */
function Gone({ e }: { e: Entry }) {
    return (
        <p className="dtab-gone">
            Удалено: <span className="dtab-gone__token">{e.token}</span>
            <button type="button" className="dtab-act" onClick={() => undoRemove(e.id)}>Вернуть</button>
        </p>
    );
}

function Play({ e }: { e: Entry }) {
    const url = e.audio.length ? `/api/dictionary/entry/${e.id}/audio/0` : null;
    const st = useSound(url ?? '');
    if (!url) return <span className="dtab-play" aria-hidden="true" />;
    return (
        <button type="button" className="dtab-play" aria-label={`${st === 'playing' ? 'Пауза' : 'Послушать'}: ${e.token}`}
            title={st === 'bad' ? 'Не играет' : undefined} disabled={st === 'bad'} onClick={() => toggleSound(url)}>
            <PlayIcon playing={st === 'playing'} />
        </button>
    );
}

/**
 * Раскрытие строки: содержимое есть у открытой и, пока она сворачивается (SIZE_MS), у только что
 * закрытой; у остальных сотен строк — пусто.
 */
function useClosing(openId: number | null) {
    const [prev, setPrev] = useState(openId);
    const [closing, setClosing] = useState<number | null>(null);
    if (prev !== openId) {
        setPrev(openId);
        setClosing(prev);
    }
    useEffect(() => {
        if (closing === null) return;
        const t = setTimeout(() => setClosing(null), SIZE_MS);
        return () => clearTimeout(t);
    }, [closing]);
    return closing;
}

function Fold({ open, children }: { open: boolean; children: ReactNode }) {
    return (
        <div className={`dtab-fold${open ? ' dtab-fold--open' : ''}`} inert={!open}>
            <div className="dtab-fold__clip">{children}</div>
        </div>
    );
}

/** Строка с уходом: та же обёртка, что у строк виджета (сворачивается по высоте). */
function Pres({ leaving, children }: { leaving: boolean; children: ReactNode }) {
    return <div className={`dict-pres${leaving ? ' dict-pres--leave' : ''}`}><div>{children}</div></div>;
}

const itemKey = (i: Item) => `${i.entry.id}`;

function Table({ items, openId, sort, setSort, today, quiet, onToggle, failed, card }: {
    items: Item[]; openId: number | null; sort: Sort; setSort: (s: Sort) => void; today: string; quiet: boolean;
    onToggle: (id: number) => void; failed: ReadonlyMap<number, string>; card: (e: Entry) => ReactNode;
}) {
    const rows = usePresence(items, itemKey, !quiet);
    const closing = useClosing(openId);
    const sortBtn = (s: Sort, label: string) => (
        <button type="button" className={`dtab-table__sort${sort === s ? ' dtab-table__sort--on' : ''}`} aria-pressed={sort === s} onClick={() => setSort(s)}>
            {label}
        </button>
    );
    return (
        <div className="dtab-table">
            <div className="dtab-table__head">
                <span className="dtab-table__cols">
                    <span />
                    {sortBtn('az', 'Слово')}
                    <span className="dtab-table__ru">Перевод</span>
                    <span className="dtab-table__type">Тип</span>
                    <span className="dtab-table__day">{sortBtn('date', 'Когда')}</span>
                </span>
                <span className="dtab-play" aria-hidden="true" />
            </div>
            {rows.map(({ item: { entry: e, gone }, key, leaving }) => {
                const open = !gone && e.id === openId;
                return (
                    <Pres key={key} leaving={leaving}>
                        <div className={`dtab-row${open ? ' dtab-row--open' : ''}`} style={markStyle(markOf(e.type))}>
                            {gone ? <Gone e={e} /> : (
                                <>
                                    <div className="dtab-row__line">
                                        <button type="button" className="dtab-table__cols dtab-row__head" aria-expanded={open} onClick={() => onToggle(e.id)}>
                                            <span className="dtab-dot" aria-hidden="true" />
                                            <span className="dtab-row__token">{e.token}</span>
                                            <span className="dtab-table__ru dtab-row__ru">{e.meaningRu}</span>
                                            <span className="dtab-table__type dtab-row__type">{TYPE_RU[e.type]}</span>
                                            <span className="dtab-table__day dtab-row__day mono">{dayLabel(e.day, today)}</span>
                                        </button>
                                        <Play e={e} />
                                    </div>
                                    {failed.has(e.id) && !open && <p className="error dtab-row__error">{failed.get(e.id)}</p>}
                                    <Fold open={open}>
                                        {(open || closing === e.id) && <div className="dtab-row__card">{card(e)}</div>}
                                    </Fold>
                                </>
                            )}
                        </div>
                    </Pres>
                );
            })}
        </div>
    );
}

function Journal({ items, openId, today, quiet, onToggle, failed, card }: {
    items: Item[]; openId: number | null; today: string; quiet: boolean;
    onToggle: (id: number) => void; failed: ReadonlyMap<number, string>; card: (e: Entry) => ReactNode;
}) {
    const gone = new Set(items.filter((i) => i.gone).map((i) => i.entry.id));
    const days = usePresence(journal(items.map((i) => i.entry)), (d) => d.day, !quiet);
    const closing = useClosing(openId);
    const ctx = { gone, openId, closing, quiet, onToggle, failed, card };
    return (
        <div className="dtab-journal">
            {days.map(({ item: d, key, leaving }) => (
                <Pres key={key} leaving={leaving}>
                    <section className="dtab-day" aria-label={dayLabel(d.day, today)}>
                        <h2 className="dtab-day__label mono">{dayLabel(d.day, today)}</h2>
                        <DayBlocks d={d} ctx={ctx} />
                    </section>
                </Pres>
            ))}
        </div>
    );
}

type JournalCtx = {
    gone: Set<number>; openId: number | null; closing: number | null; quiet: boolean;
    onToggle: (id: number) => void; failed: ReadonlyMap<number, string>; card: (e: Entry) => ReactNode;
};

function DayBlocks({ d, ctx }: { d: JournalDay; ctx: JournalCtx }) {
    const blocks = usePresence(d.blocks, (b) => b.source, !ctx.quiet);
    return (
        <div className="dtab-day__blocks">
            {blocks.map(({ item: b, key, leaving }) => (
                <Pres key={key} leaving={leaving}><Block b={b} ctx={ctx} /></Pres>
            ))}
        </div>
    );
}

function Block({ b, ctx }: { b: JournalBlock; ctx: JournalCtx }) {
    const rows = usePresence(b.entries, (e) => `${e.id}`, !ctx.quiet);
    // Фраза кусками: место слова — маркером его типа; у удалённых подсветки нет.
    const marks = b.entries.filter((e) => !ctx.gone.has(e.id) && b.spans.has(e.id))
        .map((e) => ({ e, span: b.spans.get(e.id)! }))
        .filter((m, i, list) => list.findIndex((x) => x.span[0] === m.span[0]) === i)
        .sort((x, y) => x.span[0] - y.span[0]);
    const parts: ReactNode[] = [];
    let at = 0;
    for (const { e, span: [s, end] } of marks) {
        parts.push(b.source.slice(at, s), <mark key={e.id} className="dtab-mark" style={markStyle(markOf(e.type))}>{b.source.slice(s, end)}</mark>);
        at = end;
    }
    parts.push(b.source.slice(at));
    return (
        <div className="dtab-block">
            {b.phrase && <p className={`dtab-block__phrase${b.source.length > 60 ? ' dtab-block__phrase--long' : ''}`}>{parts}</p>}
            {rows.map(({ item: e, key, leaving }) => {
                const open = !ctx.gone.has(e.id) && e.id === ctx.openId;
                return (
                    <Pres key={key} leaving={leaving}>
                        <div className="dtab-item" style={markStyle(markOf(e.type))}>
                            {ctx.gone.has(e.id) ? <Gone e={e} /> : (
                                <>
                                    <div className="dtab-row__line">
                                        <button type="button" className="dtab-item__head" aria-expanded={open} onClick={() => ctx.onToggle(e.id)}>
                                            <span className="dtab-item__token">{e.token}</span>
                                            <span className="dtab-item__ru">{e.meaningRu}</span>
                                        </button>
                                        <Play e={e} />
                                    </div>
                                    {ctx.failed.has(e.id) && !open && <p className="error dtab-row__error">{ctx.failed.get(e.id)}</p>}
                                    <Fold open={open}>
                                        {(open || ctx.closing === e.id) && <div className="dtab-item__card">{ctx.card(e)}</div>}
                                    </Fold>
                                </>
                            )}
                        </div>
                    </Pres>
                );
            })}
        </div>
    );
}

function Cards({ items, cur, today, quiet, onSelect, card }: {
    items: Item[]; cur: Entry | null; today: string; quiet: boolean; onSelect: (id: number) => void; card: (e: Entry) => ReactNode;
}) {
    const rows = usePresence(items, itemKey, !quiet);
    const list = useRef<HTMLDivElement>(null);
    // Стрелки листают список, когда фокус в нём: выбор и фокус — на соседнюю запись.
    const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
        const live = items.filter((i) => !i.gone).map((i) => i.entry);
        const at = live.findIndex((e) => e.id === cur?.id);
        const next = live[Math.min(live.length - 1, Math.max(0, at + (ev.key === 'ArrowDown' ? 1 : -1)))];
        if (!next) return;
        ev.preventDefault();
        onSelect(next.id);
        list.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
    };
    return (
        <div className="dtab-cards">
            <div ref={list} className="dtab-cards__list" role="listbox" aria-label="Записи" onKeyDown={onKeyDown}>
                {rows.map(({ item: { entry: e, gone }, key, leaving }) => (
                    <Pres key={key} leaving={leaving}>
                        {gone ? <Gone e={e} /> : (
                            <button type="button" role="option" aria-selected={e.id === cur?.id} data-id={e.id} tabIndex={e.id === cur?.id ? 0 : -1}
                                className={`dtab-cards__item${e.id === cur?.id ? ' dtab-cards__item--on' : ''}`} style={markStyle(markOf(e.type))}
                                onClick={() => onSelect(e.id)}>
                                <span className="dtab-cards__token">{e.token}</span>
                                <span className="dtab-cards__ru">{e.meaningRu}</span>
                            </button>
                        )}
                    </Pres>
                ))}
            </div>
            {cur && (
                <div className="dtab-cards__panel">
                    <div key={cur.id} className="dtab-cards__body">
                        {card(cur)}
                        <p className="dtab-card__day mono">{dayLabel(cur.day, today)}</p>
                    </div>
                </div>
            )}
        </div>
    );
}

/** Карточка записи: CardView, «Из фразы», правка перевода и удаление. */
function EntryCard({ entry: e, from, title, edit, setEdit, error, onRemove }: {
    entry: Entry; from: boolean; title: boolean; edit: Edit | null; setEdit: (f: (x: Edit | null) => Edit | null) => void;
    error: string | null; onRemove: () => void;
}) {
    const save = (text: string) => {
        const ru = text.trim();
        if (!ru || edit?.saving) return;
        if (ru === e.meaningRu) return setEdit(() => null);
        setEdit((x) => x && { ...x, saving: true, error: null });
        fetch(`/api/dictionary/entry/${e.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ meaningRu: ru }) })
            .then(async (res) => {
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
                changeEntry(data.entry as Entry);
                setEdit((x) => (x?.id === e.id ? null : x));
            })
            .catch((err: unknown) => {
                // Введённое остаётся в поле: можно поправить и нажать Enter ещё раз.
                const text = err instanceof TypeError ? 'Нет связи с сервером' : err instanceof Error ? err.message : String(err);
                setEdit((x) => (x?.id === e.id ? { ...x, saving: false, error: text } : x));
            });
    };
    const meaning = edit && (
        <div className="dtab-edit">
            <input className="dtab-edit__field" autoFocus value={edit.text} aria-label={`Перевод ${e.token}`} readOnly={edit.saving}
                onChange={(ev) => { const text = ev.target.value; setEdit((x) => x && { ...x, text }); }}
                onKeyDown={(ev) => {
                    if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) { ev.preventDefault(); save(edit.text); }
                    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); setEdit(() => null); }
                }} />
            <p className="dtab-edit__hint">
                {edit.saving ? <><span className="spinner" aria-hidden="true" /> Сохраняю…</> : edit.error ? <span className="dtab-edit__error">{edit.error}</span> : 'Enter — сохранить, Esc — отменить'}
            </p>
        </div>
    );
    return (
        <CardView entry={e} sounds={entrySounds(e)} mark={markOf(e.type)} title={title} meaning={meaning ?? undefined}>
            {from && <p className="dtab-card__from">Из фразы: {e.sourceText}</p>}
            {error && <p className="error">{error}</p>}
            <div className="dtab-card__acts">
                {!edit && <button type="button" className="dtab-act" onClick={() => setEdit(() => ({ id: e.id, text: e.meaningRu, saving: false, error: null }))}>Изменить перевод</button>}
                <button type="button" className="dtab-act dtab-act--warn" onClick={onRemove}>Удалить</button>
            </div>
        </CardView>
    );
}
