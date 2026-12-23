'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { markOf, type MarkKind } from '@/server/dictionary/journal';
import { placeAll, type Span } from '@/server/dictionary/locate';
import { entryKey, tokenKey } from '@/server/dictionary/normalize';
import type { Candidate, Entry, NewEntry, ParseResult } from '@/server/dictionary/types';
import { CardView, entrySounds, markStyle, PlayIcon, TYPE_RU, type Sound } from './CardView';
import { addEntry, current as entryNow, useEntries } from './entries';
import { ghost, usePresence, useShellHeight } from '@/components/widget/motion';
import { usePanel } from '@/components/widget/panel';
import { folded, useLit, useReceive } from '@/components/widget/send';
import { stopAll, toggleSound, useSound } from './sound';
import '@/components/widget/widget.css';
import './Dictionary.css';

// Виджет словарика (dictionary-spec.md §9, design.md «Словарик»): в корневом layout, состояние живёт
// между страницами. Одно окно, меняется содержимое: покой (поле и последние записи) → разбор → карточки;
// из покоя — сохранённая запись. Запросы — route handlers, а не server actions: те идут по очереди
// с проверкой ответа в сессии.

type Pick = { token: string; type: Candidate['type']; meaning_ru: string };
type Card = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; entry: NewEntry; sounds: Sound[] };
type View = 'rest' | 'parse' | 'cards' | 'entry';
/** Группа кандидатов — значения одного токена; span — место во фразе. */
type Group = { key: string; token: string; idx: number[]; span: Span | null };
type Parsed = { source: string; phrase: string; result: ParseResult; groups: Group[] };
/** Строка последних записей: собирается, не записалась или готова. */
type Row = { key: string; token: string; state: 'pending' | 'error' | 'ready'; entry?: Entry; error?: string; job?: SaveJob };
type SaveJob = { source: string; pick: Pick; entry?: NewEntry };
type Chosen = { key: string; pick: Pick; mark: MarkKind; label: string };

const RECENT_SHOWN = 5;

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    // Запрос не дошёл (сеть, сервер лёг) — fetch бросает «Failed to fetch»; пользователю — по-русски.
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
        .catch((e) => { throw signal?.aborted ? e : new Error('Нет связи с сервером'); });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
    return data as T;
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Разбор → группы с местом во фразе. Фраза — ввод или исправление из предупреждения: та, где нашлось
 * больше выражений (исправление бывает и всей фразой, и куском).
 */
function arrange(source: string, result: ParseResult): Parsed {
    const map = new Map<string, number[]>();
    result.candidates.forEach((c, i) => {
        const k = tokenKey(c.token);
        map.set(k, [...(map.get(k) ?? []), i]);
    });
    const list = [...map.entries()].map(([key, idx]) => ({ key, idx, token: result.candidates[idx[0]].token }));
    const fix = result.warning?.correction?.trim();
    const inSource = placeAll(source, list);
    const inFix = fix ? placeAll(fix, list) : null;
    const [phrase, spans] = inFix && inFix.size > inSource.size ? [fix!, inFix] : [source, inSource];
    const groups = list.map((g) => ({ ...g, span: spans.get(g.key) ?? null }));
    // Порядок — как во фразе; не найденные во фразе — после.
    groups.sort((a, b) => (a.span?.[0] ?? Infinity) - (b.span?.[0] ?? Infinity));
    return { source, phrase, result, groups };
}

const rowOf = (e: Entry): Row => ({ key: `id:${e.id}`, token: e.token, state: 'ready', entry: e });

/** Цвет куска фразы — по выбранному значению токена (record: запись или записывать), ничего не выбрано — по первому. */
const groupMark = (g: Group, cands: Candidate[], sel: Set<number>): MarkKind => markOf(cands[g.idx.find((i) => sel.has(i)) ?? g.idx[0]].type);

const BACK = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5" /></svg>;
const GO = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M8.8 3.8L13 8l-4.2 4.2" /></svg>;

export function Dictionary({ recent: initial }: { recent: Entry[] }) {
    const [open, setOpen] = useState(false);
    const [live, setLive] = useState(false);
    const [view, setView] = useState<View>('rest');
    const [text, setText] = useState('');
    const [parsing, setParsing] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [parsed, setParsed] = useState<Parsed | null>(null);
    const [sel, setSel] = useState<Set<number>>(new Set());
    const [whole, setWhole] = useState(false);
    const [tab, setTab] = useState<string | null>(null);
    const [drop, setDrop] = useState<Set<string>>(new Set());
    const [cards, setCards] = useState<Record<string, Card>>({});
    const [rows, setRows] = useState<Row[]>(() => initial.map(rowOf));
    const [shown, setShown] = useState<Entry | null>(null);
    // Правка, удаление и новые записи с вкладки «Словарик» — сразу здесь (entries.ts).
    const changes = useEntries();

    const root = useRef<HTMLElement>(null);
    const shell = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const field = useRef<HTMLInputElement>(null);
    const fab = useRef<HTMLButtonElement>(null);
    const textNow = useRef('');
    const parseReq = useRef<AbortController | null>(null);
    const cardReqs = useRef(new Map<string, AbortController>());
    const focusNext = useRef(false);
    /** Текст разбора в пути — повтор того же с язычка второго запроса не делает. */
    const pending = useRef<string | null>(null);
    /** Панель открыта с язычка: поле фокус не берёт, иначе пропало бы выделение на странице. */
    const quiet = useRef(false);
    const [lit, setLit] = useLit();

    useEffect(() => setLive(true), []);
    useShellHeight(shell, live);

    /**
     * Смена шага: старое содержимое гаснет поверх нового, звук и видео стихают. Фокус был в виджете —
     * переходит на первое место нового шага (иначе пропал бы вместе с нажатой кнопкой); не был — не трогается.
     */
    const go = (next: View) => {
        ghost(content.current);
        stopAll();
        focusNext.current = !!root.current?.contains(document.activeElement);
        setView(next);
    };
    useEffect(() => {
        if (!focusNext.current) return;
        focusNext.current = false;
        const target = view === 'rest' ? field.current : content.current?.querySelector<HTMLElement>('[data-first]');
        target?.focus({ preventScroll: true });
    }, [view]);

    // ── Разбор ──
    const parse = (source = text.trim()) => {
        if (!source) return;
        parseReq.current?.abort();
        const ctl = new AbortController();
        parseReq.current = ctl;
        pending.current = source;
        setParsing(true);
        setParseError(null);
        post<ParseResult>('/api/dictionary/parse', { text: source }, ctl.signal).then(
            (result) => {
                // Ответ на устаревший запрос не показывается: ввод уже другой или разбор отменён.
                if (parseReq.current !== ctl || textNow.current.trim() !== source) return;
                setParsed(arrange(source, result));
                setSel(new Set(result.candidates.flatMap((c, i) => (c.checked ? [i] : []))));
                setWhole(false);
                go('parse');
            },
            (e) => {
                if (parseReq.current !== ctl || ctl.signal.aborted || textNow.current.trim() !== source) return;
                setParseError(message(e));
            },
        ).finally(() => {
            if (parseReq.current === ctl) {
                parseReq.current = null;
                pending.current = null;
                setParsing(false);
            }
        });
    };

    const cands = parsed?.result.candidates ?? [];
    const pickAt = (i: number): Pick => ({ token: cands[i].token, type: cands[i].type, meaning_ru: cands[i].meaning_ru });
    // Выбранное — в порядке фразы; «фраза целиком» — вместо всего: токен — фраза, значение даст карточка.
    const wholePick: Pick | null = parsed && { token: parsed.phrase.trim(), type: 'phrase', meaning_ru: '' };
    const chosen: Chosen[] = !parsed ? [] : whole
        ? [{ key: entryKey(parsed.source, wholePick!), pick: wholePick!, mark: 'phrase', label: 'фраза целиком' }]
        : parsed.groups.flatMap((g) => g.idx.filter((i) => sel.has(i)).map((i) => ({
            key: entryKey(parsed.source, pickAt(i)),
            pick: pickAt(i),
            mark: markOf(cands[i].type),
            // Вкладка: у токена с несколькими значениями — перевод, иначе — как во фразе.
            label: g.idx.length > 1 ? cands[i].meaning_ru : g.span ? parsed.phrase.slice(...g.span) : g.token,
        })));
    const lone = parsed?.groups.length === 1 ? parsed.groups[0].span : null;
    const canWhole = !!parsed && /\s/.test(parsed.phrase.trim()) && !(lone && parsed.phrase.slice(...lone) === parsed.phrase.trim());

    // ── Карточки ──
    const build = (source: string, key: string, pick: Pick) => {
        cardReqs.current.get(key)?.abort();
        const ctl = new AbortController();
        cardReqs.current.set(key, ctl);
        setCards((c) => ({ ...c, [key]: { state: 'loading' } }));
        post<{ entry: NewEntry; sounds: Sound[] }>('/api/dictionary/card', { sourceText: source, pick }, ctl.signal).then(
            (r) => { if (!ctl.signal.aborted) setCards((c) => ({ ...c, [key]: { state: 'ready', ...r } })); },
            (e) => { if (!ctl.signal.aborted) setCards((c) => ({ ...c, [key]: { state: 'error', error: message(e) } })); },
        ).finally(() => { if (cardReqs.current.get(key) === ctl) cardReqs.current.delete(key); });
    };
    const toCards = () => {
        if (!parsed) return;
        for (const c of chosen) {
            const have = cards[c.key];
            if (!have || have.state === 'error') build(parsed.source, c.key, c.pick);
        }
        setTab(chosen[0]?.key ?? null);
        setDrop(new Set());
        go('cards');
    };
    /** Начатые сборки — без ответа: виджет их отбрасывает, сервер всё равно доделает и запомнит. */
    const dropBuilds = () => {
        cardReqs.current.forEach((c) => c.abort());
        cardReqs.current.clear();
        setCards((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v.state === 'ready')));
    };

    /** Отмена: в покой, ничего не пишется; ответы начатых запросов отбрасываются. */
    const cancel = () => {
        dropBuilds();
        parseReq.current?.abort();
        parseReq.current = null;
        pending.current = null;
        setParsing(false);
        setText('');
        textNow.current = '';
        go('rest');
    };

    // ── Сохранение ──
    const runSave = (key: string, job: SaveJob) => {
        post<{ entry: Entry }>('/api/dictionary/save', { sourceText: job.source, pick: job.pick, entry: job.entry }).then(
            ({ entry }) => (addEntry(entry), setRows((rs) => {
                // Та же запись могла уже стоять в списке (сохранена раньше) — остаётся одна строка.
                const at = rs.findIndex((r) => r.key === key);
                const done: Row = { key, token: entry.token, state: 'ready', entry };
                const rest = rs.filter((r) => r.key !== key && r.entry?.id !== entry.id);
                return at < 0 ? [done, ...rest] : [...rest.slice(0, at), done, ...rest.slice(at)];
            })),
            (e) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, state: 'error', error: message(e) } : r))),
        );
    };
    /**
     * Сохранить выбранное: строки сразу встают наверх с «собираю карточку…», на каждую — свой запрос.
     * Готовая карточка уходит целиком (без вызова модели); уже записанная или записываемая — только
     * поднимается наверх, второго запроса нет.
     */
    const save = (list: Chosen[]) => {
        if (!parsed) return;
        const source = parsed.source;
        const start: [string, SaveJob][] = [];
        const top: Row[] = [];
        for (const { key, pick } of list) {
            // Удалённую на вкладке запись строка не держит: то же слово сохраняется заново.
            const had = rows.find((r) => r.key === key && !(r.entry && !entryNow(r.entry, changes)));
            if (had && had.state !== 'error') { top.push(had); continue; }
            const card = cards[key];
            const job: SaveJob = { source, pick, entry: card?.state === 'ready' ? card.entry : undefined };
            start.push([key, job]);
            top.push({ key, token: pick.token, state: 'pending', job });
        }
        setRows((rs) => [...top, ...rs.filter((r) => !top.some((t) => t.key === r.key) && !(r.entry && !entryNow(r.entry, changes)))]);
        start.forEach(([key, job]) => runSave(key, job));
        setText('');
        textNow.current = '';
        dropBuilds();
        go('rest');
    };
    const retry = (r: Row) => {
        if (!r.job) return;
        setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, state: 'pending', error: undefined } : x)));
        runSave(r.key, r.job);
    };
    const dismiss = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));

    // ── Текст с язычка у выделения ──
    // Встаёт в поле и сразу разбирается (карточки сами не собираются), заменяя прошлый разбор, карточки,
    // запись или запрос — как «Отмена» и новый ввод; начатые сохранения идут дальше. Тот же текст на
    // экране или в пути — без нового запроса. Фокус остаётся на странице: выделение и язычок не пропадают.
    useReceive('dict', (t) => {
        setLit(true);
        if (folded(fab.current) && !open) {
            quiet.current = true;
            setOpen(true);
        }
        if (pending.current === t || ((view === 'parse' || view === 'cards') && parsed?.source === t)) return;
        dropBuilds();
        setParseError(null);
        setText(t);
        textNow.current = t;
        if (view !== 'rest') go('rest');
        parse(t);
    });

    // ── Панель, клавиши ──
    useEffect(() => {
        if (!open) return;
        if (quiet.current) quiet.current = false;
        else field.current?.focus({ preventScroll: true });
    }, [open]);
    const close = () => {
        setOpen(false);
        stopAll();
        fab.current?.focus();
    };
    // Открыли переводчик кнопкой — панель словарика закрывается: открыта одна (widget/panel.ts).
    usePanel('dict', open, () => { setOpen(false); stopAll(); });
    // Клавиши виджета не доходят до window: там у плеера сессии Esc — пауза, Enter и пробел её снимают.
    // React слушает на document, остановка здесь не пускает событие дальше, к window.
    const onKeyDown = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key !== 'Escape') return;
        if (view === 'parse' || view === 'cards') cancel();
        else if (view === 'entry') go('rest');
        else if (open) close();
    };

    // ── Отрисовка ──
    // Собираемые и несохранившиеся стоят наверху и не вытесняются; готовых видно RECENT_SHOWN. Готовые —
    // с правкой с вкладки; удалённые там (и ждущие удаления) не видны, «Вернуть» возвращает их на место.
    const liveRows = rows.flatMap((r) => {
        if (!r.entry) return [r];
        const e = entryNow(r.entry, changes);
        return e ? [{ ...r, entry: e }] : [];
    });
    const visibleRows = liveRows.slice(0, Math.max(RECENT_SHOWN, liveRows.filter((r) => r.state !== 'ready').length));
    const shownRows = usePresence(visibleRows, (r) => r.key);
    const current = chosen.find((c) => c.key === tab) ?? chosen[0];
    const shownNow = shown && entryNow(shown, changes);
    // Открытую здесь запись удалили на вкладке — окно возвращается в покой.
    const shownGone = view === 'entry' && !shownNow;
    useEffect(() => { if (shownGone) go('rest'); });
    const kept = chosen.filter((c) => !drop.has(c.key));

    let body: ReactNode = null;
    if (view === 'rest') {
        body = (
            <div className="dict__rest">
                <div className="dict__ask">
                    <input ref={field} className="dict__field" type="text" placeholder="Слово или фраза" aria-label="Слово или фраза"
                        value={text} enterKeyHint="go"
                        onChange={(e) => { setText(e.target.value); textNow.current = e.target.value; }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                if (!parsing) parse();
                            }
                        }} />
                    {/* Не disabled на время разбора: иначе фокус с нажатой кнопки пропал бы до ответа. */}
                    <button type="button" className="dict__go" aria-label="Разобрать" title="Разобрать — Enter" aria-busy={parsing}
                        disabled={!text.trim()} onClick={() => { if (!parsing) parse(); }}>
                        {parsing ? <span className="spinner" aria-hidden="true" /> : GO}
                    </button>
                </div>
                {parseError && <p className="dict__error dict__error--ask">{parseError}</p>}
                {shownRows.length > 0 && (
                    <div className="dict__recent" role="group" aria-label="Последние записи">
                        {shownRows.map(({ item: r, key, leaving }, i) => (
                            <div key={key} className={`dict-pres${leaving ? ' dict-pres--leave' : ''}`}>
                                <div>
                                    <RecentRow r={r} first={i === 0}
                                        onOpen={(e) => { setShown(e); go('entry'); }}
                                        onRetry={() => retry(r)} onDismiss={() => dismiss(r.key)} />
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    } else if (view === 'parse' && parsed) {
        body = (
            <Steps head={<span className="dict__label">Разбор</span>} onCancel={cancel}
                foot={(
                    <div className="dict__pair">
                        <button type="button" className="dict-btn" disabled={!chosen.length} onClick={() => save(chosen)}>
                            Сохранить{chosen.length ? ` ${chosen.length}` : ''}
                        </button>
                        <button type="button" className="dict-btn dict-btn--primary" disabled={!chosen.length} onClick={toCards}>Карточки</button>
                    </div>
                )}>
                <ParseView p={parsed} sel={sel} whole={whole} canWhole={canWhole} nothing={!chosen.length}
                    onToggleGroup={(g) => {
                        if (whole) return setWhole(false);
                        setSel((s) => {
                            const n = new Set(s);
                            if (g.idx.some((i) => n.has(i))) g.idx.forEach((i) => n.delete(i));
                            else n.add(g.idx[0]);
                            return n;
                        });
                    }}
                    onToggle={(i) => {
                        if (whole) return setWhole(false);
                        setSel((s) => {
                            const n = new Set(s);
                            if (!n.delete(i)) n.add(i);
                            return n;
                        });
                    }}
                    onWhole={() => setWhole((w) => !w)} />
            </Steps>
        );
    } else if (view === 'cards' && parsed && current) {
        body = (
            <Steps head={<BackButton label="Разбор" onClick={() => go('parse')} />} onCancel={cancel}
                foot={(
                    <div className="dict__save">
                        {chosen.length > 1 && (
                            <label className="dict__keep">
                                <input type="checkbox" checked={!drop.has(current.key)}
                                    onChange={() => setDrop((d) => {
                                        const n = new Set(d);
                                        if (!n.delete(current.key)) n.add(current.key);
                                        return n;
                                    })} />
                                Сохранить эту карточку
                            </label>
                        )}
                        <button type="button" className="dict-btn dict-btn--primary" disabled={!kept.length} onClick={() => save(kept)}>
                            {chosen.length < 2 ? 'Сохранить' : `Сохранить ${kept.length} из ${chosen.length}`}
                        </button>
                    </div>
                )}>
                {chosen.length > 1 && (
                    <div className="dict__tabs" role="tablist" aria-label="Карточки">
                        {chosen.map((c) => (
                            <button key={c.key} type="button" role="tab" aria-selected={c.key === current.key} style={markStyle(c.mark)}
                                className={`dict-tab${c.key === current.key ? ' dict-tab--now' : ''}${drop.has(c.key) ? ' dict-tab--off' : ''}`}
                                onClick={() => {
                                    if (c.key === current.key) return;
                                    ghost(content.current?.querySelector<HTMLElement>('.dict__slot:not([hidden])') ?? null);
                                    stopAll();
                                    setTab(c.key);
                                }}>
                                {c.label}
                            </button>
                        ))}
                    </div>
                )}
                {/* Все карточки на месте, видна одна: у скрытой остаётся её YouGlish — без нового поиска. */}
                {chosen.map((c) => (
                    <div key={c.key} className="dict__slot" hidden={c.key !== current.key}>
                        <CardSlot card={cards[c.key]} token={c.pick.token} mark={c.mark} onRetry={() => build(parsed.source, c.key, c.pick)} />
                    </div>
                ))}
            </Steps>
        );
    } else if (view === 'entry' && shownNow) {
        body = (
            <Steps head={<BackButton label="Назад" onClick={() => go('rest')} />}>
                <CardView entry={shownNow} sounds={entrySounds(shownNow)} mark={markOf(shownNow.type)} />
            </Steps>
        );
    }

    return (
        <div className={`dict-root${open ? ' dict-root--open' : ''}${live ? ' widget--live' : ''}`} onKeyDown={onKeyDown}>
            <button ref={fab} type="button" className="widget-fab dict-fab" aria-expanded={open} aria-controls="dict"
                title={open ? 'Закрыть словарик' : 'Словарик'} aria-label={open ? 'Закрыть словарик' : 'Словарик'}
                onClick={() => (open ? close() : setOpen(true))}>
                <Icon name={open ? 'cancel' : 'book'} />
            </button>
            <aside ref={root} id="dict" className={`widget dict${lit ? ' widget--lit' : ''}`} aria-label="Словарик" data-widget>
                <div ref={shell} className="widget__shell dict__shell">
                    <div ref={content} key={view} className={`widget__view dict__view--${view}`}>{body}</div>
                </div>
            </aside>
        </div>
    );
}

/** Шаг с закреплённой верхней строкой и кнопками, середина прокручивается. */
function Steps({ head, onCancel, foot, children }: { head: ReactNode; onCancel?: () => void; foot?: ReactNode; children: ReactNode }) {
    return (
        <>
            <div className="dict__head">
                {head}
                {onCancel && <button type="button" className="dict-text-btn" onClick={onCancel}>Отмена</button>}
            </div>
            <div className="dict__middle">{children}</div>
            {foot && <div className="dict__foot">{foot}</div>}
        </>
    );
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
    return <button type="button" className="dict__back" onClick={onClick} data-first>{BACK}{label}</button>;
}

function ParseView({ p, sel, whole, canWhole, nothing, onToggleGroup, onToggle, onWhole }: {
    p: Parsed; sel: Set<number>; whole: boolean; canWhole: boolean; nothing: boolean;
    onToggleGroup: (g: Group) => void; onToggle: (i: number) => void; onWhole: () => void;
}) {
    const cands = p.result.candidates;
    const warning = p.result.warning;
    // Фраза кусками: найденные выражения — кнопки-маркеры, между ними — текст как есть.
    const parts: ReactNode[] = [];
    if (whole) {
        parts.push(
            <button key="whole" type="button" className="dict-word dict-word--on" style={markStyle('phrase')} aria-pressed onClick={onWhole} data-first>
                {p.phrase.trim()}
            </button>,
        );
    } else {
        // Текст между выражениями — кусками без пробелов по краям: расстояние даёт зазор строки.
        const plain = (from: number, to: number) => {
            const t = p.phrase.slice(from, to).trim();
            if (t) parts.push(<span key={`t${from}`} className="dict-word dict-word--plain">{t}</span>);
        };
        let at = 0;
        p.groups.filter((g) => g.span).forEach((g, n) => {
            const [s, e] = g.span!;
            plain(at, s);
            const on = g.idx.some((i) => sel.has(i));
            parts.push(
                <button key={g.key} type="button" className={`dict-word${on ? ' dict-word--on' : ''}`} style={markStyle(groupMark(g, cands, sel))} aria-pressed={on}
                    onClick={() => onToggleGroup(g)} {...(n === 0 ? { 'data-first': true } : {})}>
                    {p.phrase.slice(s, e)}
                </button>,
            );
            at = e;
        });
        plain(at, p.phrase.length);
    }
    // Под фразой: все значения многозначного токена, выбранные однозначные и не найденные во фразе.
    const rows = whole
        ? [{ key: 'whole', i: -1, mark: 'phrase' as MarkKind }]
        // Строки — каждая по своему типу (record: сущ. и глагол — разными цветами).
        : p.groups.flatMap((g) => g.idx.filter((i) => g.idx.length > 1 || !g.span || sel.has(i)).map((i) => ({ key: `${g.key}:${i}`, i, mark: markOf(cands[i].type) })));
    const shown = usePresence(rows, (r) => r.key);
    const long = whole || p.phrase.length > 60;

    return (
        <div className="dict__parse">
            {warning && <p className="dict__warn">{warning.message_ru}</p>}
            <p className={`dict__phrase${long ? ' dict__phrase--long' : ''}`}>{parts}</p>
            <div className="dict__rows">
                {shown.map(({ item: r, key, leaving }) => {
                    const on = whole || sel.has(r.i);
                    const c = r.i >= 0 ? cands[r.i] : null;
                    return (
                        <div key={key} className={`dict-pres${leaving ? ' dict-pres--leave' : ''}`}>
                            <div>
                                <button type="button" className={`dict-cand${on ? ' dict-cand--on' : ''}`} style={markStyle(r.mark)} aria-pressed={on}
                                    onClick={() => (c ? onToggle(r.i) : onWhole())}>
                                    <span className="dict-cand__box" aria-hidden="true" />
                                    <span className="dict-cand__text">
                                        <span className="dict-cand__token">
                                            {c ? c.token : p.phrase.trim()} <span className="dict-cand__type">{TYPE_RU[c ? c.type : 'phrase']}</span>
                                        </span>
                                        {c && <span className="dict-cand__ru">{c.meaning_ru}</span>}
                                    </span>
                                </button>
                            </div>
                        </div>
                    );
                })}
                {nothing && <p className="dict__hint">Нажми на слово или выражение, чтобы выбрать</p>}
                {canWhole && (
                    <button type="button" className="dict__whole" aria-pressed={whole} onClick={onWhole}>
                        {whole ? 'Вернуть разбивку' : 'Взять фразу целиком'}
                    </button>
                )}
            </div>
        </div>
    );
}

function CardSlot({ card, token, mark, onRetry }: { card: Card | undefined; token: string; mark: MarkKind; onRetry: () => void }) {
    if (!card || card.state === 'loading') {
        return (
            <div className="dict-card" style={markStyle(mark)}>
                <h3 className="dict-card__token">{token}</h3>
                <p className="dict__wait"><span className="spinner" aria-hidden="true" />собираю карточку…</p>
            </div>
        );
    }
    if (card.state === 'error') {
        return (
            <div className="dict-card" style={markStyle(mark)}>
                <h3 className="dict-card__token">{token}</h3>
                <p className="dict__error">{card.error} · <button type="button" className="linklike" onClick={onRetry}>Повторить</button></p>
            </div>
        );
    }
    return <CardView entry={card.entry} sounds={card.sounds} mark={mark} />;
}

function RecentRow({ r, first, onOpen, onRetry, onDismiss }: {
    r: Row; first: boolean; onOpen: (e: Entry) => void; onRetry: () => void; onDismiss: () => void;
}) {
    const sound = r.entry?.audio.length ? `/api/dictionary/entry/${r.entry.id}/audio/0` : null;
    return (
        <div className={`dict-recent${first ? ' dict-recent--first' : ''}${r.state === 'error' ? ' dict-recent--error' : ''}`}>
            <button type="button" className="dict-recent__open" disabled={r.state !== 'ready'} onClick={() => r.entry && onOpen(r.entry)}>
                <span className="dict-recent__token">{r.token}</span>
                <span className={`dict-recent__note${r.state === 'error' ? ' dict-recent__note--error' : ''}`}>
                    {r.state === 'pending' ? 'собираю карточку…' : r.state === 'error' ? r.error : r.entry!.meaningRu}
                </span>
            </button>
            {r.state === 'pending' && <span className="spinner dict-recent__spin" aria-hidden="true" />}
            {r.state === 'error' && (
                <span className="dict-recent__fix">
                    <button type="button" className="dict-text-btn" onClick={onRetry}>Повторить</button>
                    <button type="button" className="dict-icon" aria-label={`Убрать ${r.token}`} title="Убрать" onClick={onDismiss}><Icon name="cancel" /></button>
                </span>
            )}
            {r.state === 'ready' && sound && <RecentPlay url={sound} token={r.token} />}
        </div>
    );
}

function RecentPlay({ url, token }: { url: string; token: string }) {
    const st = useSound(url);
    return (
        <button type="button" className="dict-recent__play" aria-label={`${st === 'playing' ? 'Пауза' : 'Послушать'} ${token}`}
            title={st === 'bad' ? 'Не играет' : undefined} disabled={st === 'bad'} onClick={() => toggleSound(url)}>
            <PlayIcon playing={st === 'playing'} />
        </button>
    );
}
