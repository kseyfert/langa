'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '@/components/Icon';
import { loadYouglish, Youglish, type YGApi } from '@/components/Article';
import { tokenKey } from '@/server/dictionary/normalize';
import type { Candidate, EntryType, NewEntry, ParseResult } from '@/server/dictionary/types';
import './Dictionary.css';

// Виджет словарика (dictionary-spec.md, «Интерфейс»): в корневом layout, состояние живёт между страницами.
// Два шага: разбор ввода — кандидаты с галочками; карточки — сборка без записи в базу.
// Запросы — route handlers, а не server actions: те идут по очереди с проверкой ответа в сессии.

const TYPE_RU: Record<EntryType, string> = {
    noun: 'сущ.',
    verb: 'глагол',
    adjective: 'прил.',
    adverb: 'нареч.',
    phrasal_verb: 'фразовый глагол',
    collocation: 'сочетание',
    idiom: 'идиома',
    phrase: 'фраза',
    other: 'другое',
};

/** Уже этой ширины карточка вмещает YouGlish (их плеер и наша строка управления); уже — их страница во вкладке. */
const YOUGLISH_MIN_WIDTH = 300;
/** Рамка .yg вокруг iframe: отступы --s-3 и линейки по бокам. */
const YG_INSET = 26;
/**
 * Высота окна YouGlish у узкого iframe. Их плеер почти не меняет высоту с шириной: 198px при ширине 282,
 * 206 при 362, 215 при 454 (замерено в браузере 2026-12-22) — около 170 + ширина / 10. Постоянные 216
 * статьи откалиброваны на 454: в карточке снизу выглянула бы полоса их интерфейса. Пиксель — в запас.
 */
const ygHeight = (frameWidth: number) => Math.floor(170 + frameWidth / 10) - 1;

type Pick = { whole: true } | { whole?: false; token: string; type: EntryType; meaning_ru: string };
type Sound = { source: 'wiktionary' | 'merriam-webster' | 'piper'; accent: 'uk' | 'us'; url: string };
type Card =
    | { state: 'loading' }
    | { state: 'error'; error: string }
    | { state: 'ready'; entry: NewEntry; sounds: Sound[] };
type Parsed = { source: string; result: ParseResult };

/** Ключ готовой карточки: ввод и выбранное значение. Тот же кандидат — та же карточка, без нового вызова модели. */
const cardKey = (source: string, p: Pick) =>
    p.whole ? `${source}\u0000*` : [source, tokenKey(p.token), p.type, p.meaning_ru].join('\u0000');

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
    return data as T;
}

/** Группы кандидатов по токену в порядке ответа: значения одного токена — вместе. */
function groupsOf(cands: Candidate[]) {
    const map = new Map<string, number[]>();
    cands.forEach((c, i) => {
        const k = tokenKey(c.token);
        map.set(k, [...(map.get(k) ?? []), i]);
    });
    return [...map.entries()].map(([key, idx]) => ({ key, idx, checked: idx.some((i) => cands[i].checked) }));
}

// Один звук за раз: новый ▶ останавливает прежний.
let playing: HTMLAudioElement | null = null;
function play(url: string) {
    playing?.pause();
    playing = new Audio(url);
    return playing.play();
}

export function Dictionary() {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    const [parsing, setParsing] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [parsed, setParsed] = useState<Parsed | null>(null);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [promoted, setPromoted] = useState<Set<string>>(new Set());
    const [whole, setWhole] = useState(false);
    const [step, setStep] = useState<'pick' | 'cards'>('pick');
    const [cards, setCards] = useState<Record<string, Card>>({});
    const field = useRef<HTMLTextAreaElement>(null);
    const fab = useRef<HTMLButtonElement>(null);
    const textNow = useRef('');
    const request = useRef<AbortController | null>(null);

    // Фокус остался в поле — текст выделен: следующее слово вводится сразу, поверх.
    const selectIfFocused = () => {
        if (document.activeElement === field.current) field.current?.select();
    };

    const parse = () => {
        const source = text.trim();
        if (!source) return;
        request.current?.abort();
        const ctl = new AbortController();
        request.current = ctl;
        setParsing(true);
        setParseError(null);
        post<ParseResult>('/api/dictionary/parse', { text: source }, ctl.signal).then(
            (result) => {
                // Ответ на устаревший запрос не показывается: ввод уже другой.
                if (request.current !== ctl || textNow.current.trim() !== source) return;
                setParsed({ source, result });
                setSelected(new Set(result.candidates.flatMap((c, i) => (c.checked ? [i] : []))));
                setPromoted(new Set());
                setWhole(false);
                setStep('pick');
                selectIfFocused();
            },
            (e) => {
                if (request.current !== ctl || ctl.signal.aborted || textNow.current.trim() !== source) return;
                setParseError(e instanceof Error ? e.message : String(e));
                selectIfFocused();
            },
        ).finally(() => {
            if (request.current === ctl) {
                request.current = null;
                setParsing(false);
            }
        });
    };

    const cands = parsed?.result.candidates ?? [];
    const groups = groupsOf(cands);
    const shown = groups.filter((g) => g.checked || promoted.has(g.key));
    const simple = groups.filter((g) => !g.checked && !promoted.has(g.key));
    // Порядок карточек — порядок строк на экране.
    const picks: Pick[] = !parsed ? [] : whole
        ? [{ whole: true }]
        : shown.flatMap((g) => g.idx).filter((i) => selected.has(i)).map((i) => ({ token: cands[i].token, type: cands[i].type, meaning_ru: cands[i].meaning_ru }));
    const canWhole = !!parsed && /\s/.test(parsed.source);

    const toggle = (i: number) => setSelected((s) => {
        const n = new Set(s);
        if (!n.delete(i)) n.add(i);
        return n;
    });
    const promote = (g: { key: string; idx: number[] }) => {
        setPromoted((p) => new Set(p).add(g.key));
        setSelected((s) => new Set(s).add(g.idx[0]));
    };

    const build = (source: string, p: Pick) => {
        const key = cardKey(source, p);
        setCards((c) => ({ ...c, [key]: { state: 'loading' } }));
        post<{ entry: NewEntry; sounds: Sound[] }>('/api/dictionary/card', p.whole ? { sourceText: source, whole: true } : { sourceText: source, pick: p }).then(
            (r) => setCards((c) => ({ ...c, [key]: { state: 'ready', ...r } })),
            (e) => setCards((c) => ({ ...c, [key]: { state: 'error', error: e instanceof Error ? e.message : String(e) } })),
        );
    };

    const showCards = () => {
        if (!parsed) return;
        for (const p of picks) {
            const c = cards[cardKey(parsed.source, p)];
            if (!c || c.state === 'error') build(parsed.source, p);
        }
        setStep('cards');
    };

    // Открыта плавающая панель (узкое окно) — поле в фокусе: панель открыли, чтобы ввести слово.
    useEffect(() => {
        if (open) field.current?.focus();
    }, [open]);

    const close = () => {
        setOpen(false);
        fab.current?.focus();
    };

    // Клавиши виджета не доходят до window: там у плеера сессии Esc — пауза, Enter и пробел её снимают.
    // React слушает на document, остановка здесь не пускает событие дальше, к window.
    const onKeyDown = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Escape' && open) close();
    };

    return (
        <div className={`dict-root${open ? ' dict-root--open' : ''}`} onKeyDown={onKeyDown}>
            <button ref={fab} type="button" className="dict-fab" aria-expanded={open} aria-controls="dict"
                title={open ? 'Закрыть словарик' : 'Словарик'} aria-label={open ? 'Закрыть словарик' : 'Словарик'}
                onClick={() => (open ? close() : setOpen(true))}>
                <Icon name={open ? 'cancel' : 'book'} />
            </button>
            <aside id="dict" className="dict" aria-label="Словарик">
                <div className="dict__head">
                    <h2 className="dict__title">Словарик</h2>
                    <button type="button" className="icon-btn dict__close" title="Закрыть" aria-label="Закрыть словарик" onClick={close}>
                        <Icon name="cancel" />
                    </button>
                </div>
                <textarea ref={field} className="input dict__field" rows={2} placeholder="Слово или фраза" aria-label="Слово или фраза"
                    value={text}
                    onChange={(e) => { setText(e.target.value); textNow.current = e.target.value; }}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            parse();
                        }
                    }} />
                <div className="dict__ask">
                    {/* Пока разбирает — спиннер на месте подписи, ширина кнопки та же. Не disabled: иначе фокус
                        с нажатой кнопки потерялся бы до прихода ответа. */}
                    <button type="button" className={`btn dict__parse${parsing ? ' dict__parse--busy' : ''}`} disabled={!text.trim()}
                        onClick={() => { if (!parsing) parse(); }} title="Разобрать — Enter" aria-busy={parsing}>
                        <span className="dict__parse-label">Разобрать</span>
                        {parsing && <span className="spinner" aria-hidden="true" />}
                    </button>
                </div>
                {!parsing && (parseError || parsed) && (
                    <div className="dict__body">
                        {parseError && <p className="error">{parseError}</p>}
                        {!parseError && parsed && step === 'pick' && (
                            <Candidates parsed={parsed} shown={shown} simple={simple} selected={selected} whole={whole} canWhole={canWhole}
                                onToggle={toggle} onPromote={promote} onWhole={setWhole} />
                        )}
                        {!parseError && parsed && step === 'cards' && (
                            <ul className="dict__cards">
                                {picks.map((p) => {
                                    const key = cardKey(parsed.source, p);
                                    return <CardView key={key} pick={p} source={parsed.source} card={cards[key]} onRetry={() => build(parsed.source, p)} />;
                                })}
                            </ul>
                        )}
                    </div>
                )}
                {/* Блок действий — вне прокрутки, всегда внизу виджета: до «Назад» не листать карточки. */}
                {!parsing && !parseError && parsed && (
                    <div className="dict__actions">
                        {step === 'pick' ? (
                            <>
                                <button type="button" className="btn" disabled title="Скоро">Сохранить</button>
                                <button type="button" className="btn btn--primary" disabled={picks.length === 0} onClick={showCards}>Карточки</button>
                            </>
                        ) : (
                            <button type="button" className="btn btn--quiet" onClick={() => setStep('pick')}>Назад</button>
                        )}
                    </div>
                )}
            </aside>
        </div>
    );
}

type Group = { key: string; idx: number[] };

function Candidates({ parsed, shown, simple, selected, whole, canWhole, onToggle, onPromote, onWhole }: {
    parsed: Parsed; shown: Group[]; simple: Group[]; selected: Set<number>; whole: boolean; canWhole: boolean;
    onToggle: (i: number) => void; onPromote: (g: Group) => void; onWhole: (v: boolean) => void;
}) {
    const { candidates: cands, warning } = parsed.result;
    return (
        <>
            {warning && (
                <p className="banner dict__warning">
                    {warning.message_ru}
                    {warning.correction && <> <span className="dict__fix">→ {warning.correction}</span></>}
                </p>
            )}
            <ul className={`dict__cands${whole ? ' dict__cands--off' : ''}`}>
                {shown.map((g) => {
                    const c = cands[g.idx[0]];
                    return (
                        <li key={g.key} className="dict__cand">
                            {g.idx.map((i, n) => (
                                <label key={i} className={`dict__opt${n ? ' dict__opt--alt' : ''}`}>
                                    <input type="checkbox" checked={selected.has(i)} disabled={whole} onChange={() => onToggle(i)} />
                                    <span>
                                        {!n && <span className="dict__token">{c.token}</span>}
                                        {(!n || cands[i].type !== c.type) && <span className="dict__type">{TYPE_RU[cands[i].type]}</span>}
                                        <span className="dict__ru">{cands[i].meaning_ru}</span>
                                    </span>
                                </label>
                            ))}
                            {c.existing.length > 0 && (
                                <p className="dict__existing">В словаре: {c.existing.map((e) => e.meaning_ru).join(' · ')}</p>
                            )}
                        </li>
                    );
                })}
            </ul>
            {simple.length > 0 && (
                <p className={`dict__simple${whole ? ' dict__cands--off' : ''}`}>
                    Простые:{' '}
                    {simple.map((g, n) => (
                        <span key={g.key}>
                            {n > 0 && ', '}
                            <button type="button" className="linklike" disabled={whole} title="Добавить в выбранные" onClick={() => onPromote(g)}>
                                {cands[g.idx[0]].token}
                            </button>
                        </span>
                    ))}
                </p>
            )}
            {canWhole && (
                <label className="dict__opt dict__whole">
                    <input type="checkbox" checked={whole} onChange={(e) => onWhole(e.target.checked)} />
                    <span>Добавить фразу целиком</span>
                </label>
            )}
        </>
    );
}

const ACCENT = { uk: 'UK', us: 'US' } as const;

function CardView({ pick, source, card, onRetry }: { pick: Pick; source: string; card: Card | undefined; onRetry: () => void }) {
    const box = useRef<HTMLLIElement>(null);
    const [YG, setYG] = useState<YGApi | null>(null);
    const [yg, setYg] = useState<'off' | 'loading' | 'on' | string>('off');
    const [bad, setBad] = useState<Set<string>>(new Set());
    const token = pick.whole ? source : pick.token;

    if (!card || card.state === 'loading') {
        return (
            <li className="dict-card">
                <p className="dict-card__wait">
                    <span className="spinner" aria-hidden="true" />
                    <span><span className="dict__token">{token}</span> <span className="muted">— собираю карточку…</span></span>
                </p>
            </li>
        );
    }
    if (card.state === 'error') {
        return (
            <li className="dict-card">
                <p className="dict__token">{token}</p>
                <p className="error">{card.error} · <button type="button" className="linklike" onClick={onRetry}>Повторить</button></p>
            </li>
        );
    }
    const { entry, sounds } = card;

    // YouGlish — только по кнопке: до нажатия от них не грузится ничего. Узкая карточка — их страница во вкладке.
    const youglish = () => {
        if (yg !== 'off') return setYg('off');
        if ((box.current?.clientWidth ?? 0) < YOUGLISH_MIN_WIDTH) {
            window.open(`https://youglish.com/pronounce/${encodeURIComponent(entry.youglishQuery)}/english/uk`, '_blank', 'noopener');
            return;
        }
        setYg('loading');
        loadYouglish().then((api) => { setYG(api); setYg('on'); }, (e) => setYg(e instanceof Error ? e.message : String(e)));
    };

    return (
        <li ref={box} className="dict-card">
            <p className="dict-card__head">
                <span className="dict__token">{entry.token}</span>
                <span className="dict__type">{TYPE_RU[entry.type]}</span>
                <span className="mono dict-card__ipa">{entry.transcription}</span>
            </p>
            <p className="dict-card__ru">{entry.meaningRu}</p>
            <p className="dict-card__en">{entry.meaningEn}</p>
            <div className="dict-card__sounds">
                {sounds.map((s) => (
                    <button key={s.url} type="button" className="dict-card__sound"
                        title={bad.has(s.url) ? 'Не играет' : s.source === 'piper' ? 'Синтез речи, британский' : s.source === 'wiktionary' ? 'Wiktionary, британская запись' : 'Merriam-Webster, американская запись'}
                        onClick={() => play(s.url).catch(() => setBad((b) => new Set(b).add(s.url)))}>
                        <Icon name="play" />
                        {ACCENT[s.accent]}
                        {s.source === 'piper' && <span className="dict-card__synth">синтез</span>}
                    </button>
                ))}
                <button type="button" className="dict-card__sound" aria-expanded={yg === 'on'} onClick={youglish}
                    title="Примеры произношения в видео">
                    YouGlish
                </button>
            </div>
            {yg === 'loading' && <p className="muted dict__note">Загружаю…</p>}
            {yg !== 'off' && yg !== 'loading' && yg !== 'on' && <p className="error">{yg}</p>}
            {yg === 'on' && YG && (
                <Youglish YG={YG} items={[{ word: entry.youglishQuery, accent: 'uk', label: entry.youglishQuery }]}
                    videoHeight={ygHeight((box.current?.clientWidth ?? 0) - YG_INSET)} />
            )}
            <ul className="dict-card__examples">
                {entry.examples.map((x, i) => (
                    <li key={i}>
                        <span className="dict-card__ex-en">{x.en}</span>
                        <span className="dict-card__ex-ru">{x.ru}</span>
                    </li>
                ))}
            </ul>
        </li>
    );
}
