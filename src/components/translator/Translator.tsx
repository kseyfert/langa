'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from '@/components/Icon';
import { ghost, useShellHeight } from '@/components/widget/motion';
import { usePanel } from '@/components/widget/panel';
import { folded, useLit, useReceive } from '@/components/widget/send';
import '@/components/widget/widget.css';
import './Translator.css';

// Переводчик (translator-spec.md): окно слева, парное словарику. Перевод — Google через /api/translate,
// история — 5 последних в localStorage. Ни модели, ни базы.

type Result = { from: string; to: string; forms?: string[] };

const HISTORY_KEY = 'langa-translator-history';
const HISTORY_SIZE = 5;

/** История из localStorage; недоступное или битое хранилище — пустая история. */
function readHistory(): Result[] {
    try {
        const list = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
        if (!Array.isArray(list)) return [];
        return list.filter((r): r is Result => typeof r?.from === 'string' && typeof r?.to === 'string'
            && (r.forms === undefined || (Array.isArray(r.forms) && r.forms.every((f: unknown) => typeof f === 'string'))))
            .slice(0, HISTORY_SIZE);
    } catch {
        return [];
    }
}
function writeHistory(list: Result[]) {
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    } catch {
        // Хранилище недоступно (приватный режим, переполнено) — история живёт до перезагрузки.
    }
}

const GO = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M8.8 3.8L13 8l-4.2 4.2" /></svg>;
const CLEAR = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>;

/** Длинный перевод — шрифтом поменьше, как длинная фраза словарика. */
const LONG = 40;

export function Translator() {
    const [open, setOpen] = useState(false);
    const [live, setLive] = useState(false);
    const [text, setText] = useState('');
    const [result, setResult] = useState<Result | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [history, setHistory] = useState<Result[]>([]);

    const root = useRef<HTMLElement>(null);
    const shell = useRef<HTMLDivElement>(null);
    const below = useRef<HTMLDivElement>(null);
    const field = useRef<HTMLTextAreaElement>(null);
    const fab = useRef<HTMLButtonElement>(null);
    const req = useRef<AbortController | null>(null);
    /** Текст запроса в пути — повтор того же с язычка второго запроса не делает. */
    const pending = useRef<string | null>(null);
    /** Панель открыта с язычка: поле фокус не берёт, иначе пропало бы выделение на странице. */
    const quiet = useRef(false);
    const [lit, setLit] = useLit();

    // История — после гидратации (на сервере её нет); движение включается кадром позже, чтобы окно,
    // выросшее под историю при загрузке, не анимировалось.
    useEffect(() => {
        setHistory(readHistory());
        const f = requestAnimationFrame(() => setLive(true));
        return () => cancelAnimationFrame(f);
    }, []);
    useShellHeight(shell, live);

    // Поле растёт по тексту до 6 строк (предел — max-height в CSS), дальше прокрутка.
    useLayoutEffect(() => {
        const el = field.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [text, open]);

    const view = result ? 'done' : 'rest';
    /** Смена того, что под полем: старое гаснет поверх нового (как смена шага словарика). */
    const swap = () => ghost(below.current);

    const show = (r: Result) => {
        swap();
        setResult(r);
        setText(r.from);
        setError(null);
        // Повтор поднимается наверх, хранится 5.
        setHistory((list) => {
            const next = [r, ...list.filter((h) => h.from !== r.from)].slice(0, HISTORY_SIZE);
            writeHistory(next);
            return next;
        });
    };

    /** Перевести поле (Enter, стрелка): уже переведённое не переводится заново. */
    const translate = () => {
        if (text.trim() && !result) request(text.trim());
    };
    const request = (source: string) => {
        req.current?.abort();
        const ctl = new AbortController();
        req.current = ctl;
        pending.current = source;
        setBusy(true);
        setError(null);
        fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: source }), signal: ctl.signal })
            .catch(() => { throw new Error('Нет связи с сервером'); })
            .then(async (res) => {
                const data = await res.json().catch(() => null);
                if (!res.ok) throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
                return data as { translation: string; forms?: string[] };
            })
            .then(
                // Ответ на устаревший запрос (текст правили или очистили) — мимо.
                (d) => { if (req.current === ctl) show({ from: source, to: d.translation, ...(d.forms ? { forms: d.forms } : {}) }); },
                (e) => { if (req.current === ctl) setError(e instanceof Error ? e.message : String(e)); },
            )
            .finally(() => {
                if (req.current !== ctl) return;
                req.current = null;
                pending.current = null;
                setBusy(false);
            });
    };

    /** Запрос в полёте больше не нужен: ответ на него проигнорируется. */
    const drop = () => {
        req.current?.abort();
        req.current = null;
        pending.current = null;
        setBusy(false);
    };
    const edit = (value: string) => {
        if (result) swap();
        drop();
        setText(value);
        setResult(null);
        setError(null);
    };
    const clear = () => {
        edit('');
        field.current?.focus({ preventScroll: true });
    };

    // ── Текст с язычка у выделения ──
    // Встаёт в поле и сразу переводится, заменяя прошлый перевод или запрос; тот же текст на экране или
    // в пути — без нового запроса. Фокус остаётся на странице: выделение и язычок не пропадают.
    useReceive('translator', (t) => {
        setLit(true);
        if (folded(fab.current) && !open) {
            quiet.current = true;
            setOpen(true);
        }
        if (result?.from === t || pending.current === t) return;
        if (result) swap();
        drop();
        setText(t);
        setResult(null);
        setError(null);
        request(t);
    });

    // ── Панель, клавиши ──
    useEffect(() => {
        if (!open) return;
        if (quiet.current) quiet.current = false;
        else field.current?.focus({ preventScroll: true });
    }, [open]);
    const close = () => {
        setOpen(false);
        fab.current?.focus();
    };
    // Открыли словарик кнопкой — панель переводчика закрывается: открыта одна (widget/panel.ts).
    usePanel('translator', open, () => setOpen(false));
    // Клавиши не доходят до window: там у плеера сессии Esc — пауза, Enter и пробел её снимают.
    const onKeyDown = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key !== 'Escape') return;
        if (text || result) clear();
        else if (open) close();
    };

    return (
        <div className={`tr-root${open ? ' tr-root--open' : ''}${live ? ' widget--live' : ''}`} onKeyDown={onKeyDown}>
            <button ref={fab} type="button" className="widget-fab tr-fab" aria-expanded={open} aria-controls="translator"
                title={open ? 'Закрыть переводчик' : 'Переводчик'} aria-label={open ? 'Закрыть переводчик' : 'Переводчик'}
                onClick={() => (open ? close() : setOpen(true))}>
                <Icon name={open ? 'cancel' : 'swap'} />
            </button>
            <aside ref={root} id="translator" className={`widget tr${lit ? ' widget--lit' : ''}`} aria-label="Переводчик" data-widget>
                <div ref={shell} className="widget__shell tr__shell">
                    <div className="tr__ask">
                        <textarea ref={field} className="tr__field" rows={1} placeholder="Перевести" aria-label="Текст для перевода"
                            value={text} onChange={(e) => edit(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                                e.preventDefault();
                                translate();
                            }} />
                        {result ? (
                            <button type="button" className="tr__btn tr__btn--clear" aria-label="Очистить" title="Очистить — Esc" onClick={clear}>{CLEAR}</button>
                        ) : (
                            <button type="button" className="tr__btn" aria-label="Перевести" title="Перевести — Enter" aria-busy={busy}
                                disabled={!text.trim() && !busy} onClick={translate}>
                                {busy ? <span className="spinner" aria-hidden="true" /> : GO}
                            </button>
                        )}
                    </div>
                    {error && <p className="tr__error" role="alert">{error}</p>}
                    <div ref={below} key={view} className="widget__view tr__below">
                        {result ? (
                            <div className="tr__result" aria-live="polite">
                                <p className={`tr__to${result.to.length > LONG ? ' tr__to--long' : ''}`}>{result.to}</p>
                                {result.forms && (
                                    <div className="tr__forms" role="group" aria-label="Три формы глагола">
                                        {result.forms.map((f, i) => <span key={i} className="tr__form">{f}</span>)}
                                    </div>
                                )}
                            </div>
                        ) : history.length > 0 && (
                            <div className="tr__history" role="group" aria-label="Последние переводы">
                                {history.map((h) => (
                                    <button key={h.from} type="button" className="tr-recent" onClick={() => { drop(); show(h); }}>
                                        <span className="tr-recent__from">{h.from}</span>
                                        <span className="tr-recent__to">{h.to}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </aside>
        </div>
    );
}
