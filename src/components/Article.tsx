'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon';
import { PHOTO_NAME, photoUrl, type Answers, type YouglishItem } from '@/server/catalog/article';
import { AnswerField, fieldOf, useAnswers, type FieldSpec } from './ArticleAnswers';
import './Article.css';

type YGWidget = {
    fetch(query: string, lang: string, accent?: string): void;
    previous(): void;
    next(): void;
    replay(): void;
    play(): void;
    pause(): void;
    setSpeed(rate: number): void;
    close(): void;
};
export type YGApi = { Widget: new (id: string, options: Record<string, unknown>) => YGWidget };
declare global {
    interface Window {
        onYouglishAPIReady?: () => void;
        YG?: YGApi;
    }
}

/**
 * От интерфейса YouGlish — только видео: субтитр и управление наши. Строкой, а не числом: widget.js
 * подменяет ложное components (0) на 255 — весь их интерфейс; «0» истинно и даёт ноль флагов.
 */
const YOUGLISH_COMPONENTS = '0';
/** Шире виджет не нужен: это пример в живой речи, а не главное на странице. */
const YOUGLISH_WIDTH = 480;
/**
 * Видимая часть их iframe — только плеер: рекламный блок и «powered by» под ним уходят за край. Плеер в iframe не 16:9: при ширине 454 (колонка статьи на
 * десктопе) он занимает полосу 1–215px, высоту задаёт их вёрстка, а не ширина — замерено в браузере
 * 2026-10-29. Уже iframe — плеер ниже, и из-под края покажется их зазор: обрезка видна сразу.
 */
const YOUGLISH_VIDEO_HEIGHT = 216;
const SPEEDS = [0.75, 1];

// Скрипт YouGlish — один раз на страницу и только после первого нажатия: до него от YouGlish не грузится ничего.
let youglish: Promise<YGApi> | null = null;
export function loadYouglish(): Promise<YGApi> {
    youglish ??= new Promise((resolve, reject) => {
        window.onYouglishAPIReady = () => resolve(window.YG!);
        const s = document.createElement('script');
        s.src = 'https://youglish.com/public/emb/widget.js';
        s.async = true;
        s.onerror = () => {
            youglish = null;
            s.remove();
            reject(new Error('YouGlish не загрузился'));
        };
        document.head.append(s);
    });
    return youglish;
}

let widgets = 0;

/** Цвета их iframe — из токенов страницы на момент открытия: в тёмной теме свои. */
function tokenColors(): Record<string, string> {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
        backgroundColor: v('--paper-lift'),
        panelsBackgroundColor: v('--paper-deep'),
        textColor: v('--ink-soft'),
        linkColor: v('--speak'),
        markerColor: v('--speak-bg'),
    };
}

/** Субтитр YouGlish приходит URL-кодированным; искомое слово в [[[…]]] — нечётные куски. */
function captionParts(caption: string): string[] {
    let text = caption;
    try { text = decodeURIComponent(caption); } catch { /* уже раскодирован */ }
    return text.split(/\[\[\[(.*?)\]\]\]/);
}

/** Сколько слов видно в переключателе; остальные — за краем окна. */
const WORDS_VISIBLE = 3;

/**
 * Переключатель слов: окно на WORDS_VISIBLE слов, выбранное по возможности в середине. Смена слова —
 * подложка выбранного и лента едут к новому месту (transition в CSS), а не перескакивают. Шаг к
 * соседнему слову — треугольники на краях: не шевроны, как у кнопок примеров справа.
 */
function WordPicker({ items, pick, onPick }: { items: YouglishItem[]; pick: number; onPick: (i: number) => void }) {
    const n = items.length;
    const off = Math.max(0, Math.min(pick - 1, n - WORDS_VISIBLE));
    const last = Math.min(off + WORDS_VISIBLE, n) - 1;
    const opts = useRef<(HTMLButtonElement | null)[]>([]);
    const [geo, setGeo] = useState<{ x: number; w: number; px: number; pw: number } | null>(null);
    const steps = n > WORDS_VISIBLE;

    // До отрисовки: сдвиг ленты и подложка — по замеру слов, ширина у них разная. Окно — по самому
    // широкому из возможных окон, постоянное: стрелки по краям не ездят вместе с лентой;
    // тройка поуже стоит в нём по центру.
    useLayoutEffect(() => {
        const els = opts.current.slice(0, n) as HTMLButtonElement[];
        const span = (a: number, b: number) => els[b].offsetLeft + els[b].offsetWidth - els[a].offsetLeft;
        let w = 0;
        for (let o = 0; o + WORDS_VISIBLE <= n || o === 0; o++) w = Math.max(w, span(o, Math.min(o + WORDS_VISIBLE, n) - 1));
        setGeo({ x: els[off].offsetLeft - (w - span(off, last)) / 2, w, px: els[pick].offsetLeft, pw: els[pick].offsetWidth });
    }, [n, off, last, pick]);

    return (
        <span className="yg__words">
            {steps && (
                <button type="button" className="yg__step" title="Предыдущее слово" aria-label="Предыдущее слово"
                    disabled={pick === 0} onClick={() => onPick(pick - 1)}>
                    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M6 1L2 4l4 3z" fill="currentColor" /></svg>
                </button>
            )}
            <span className="yg__window" style={geo ? { width: geo.w } : undefined}>
                <span className="yg__track" role="radiogroup" aria-label="Слово" style={geo ? { transform: `translateX(${-geo.x}px)` } : undefined}>
                    {geo && <span className="yg__pill" style={{ transform: `translateX(${geo.px}px)`, width: geo.pw }} />}
                    {items.map((it, i) => (
                        // Слова вне трёх видимых — без Tab (фокус прокрутил бы окно мимо сдвига ленты) и прозрачные:
                        // окно шире узкой тройки, и соседнее слово иначе выглядывало бы обрезанным.
                        <button key={i} ref={(el) => { opts.current[i] = el; }} type="button" role="radio" aria-checked={pick === i}
                            tabIndex={i >= off && i <= last ? 0 : -1}
                            className={`yg__opt${pick === i ? ' yg__opt--on' : ''}${i < off || i > last ? ' yg__opt--out' : ''}`} onClick={() => onPick(i)}>
                            {it.label}
                            {it.accent && <sub className="yg__accent">{it.accent}</sub>}
                        </button>
                    ))}
                </span>
            </span>
            {steps && (
                <button type="button" className="yg__step" title="Следующее слово" aria-label="Следующее слово"
                    disabled={pick === n - 1} onClick={() => onPick(pick + 1)}>
                    <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2 1l4 3-4 3z" fill="currentColor" /></svg>
                </button>
            )}
        </span>
    );
}

/** Пауза и запуск видео: для словарика, где одновременно играет что-то одно. */
type YGEvents = { onPlay?: () => void };

/**
 * Виджет YouGlish в host (div): поиск query, субтитр, число найденного, скорость (держится при смене
 * примера и слова), управление. Разметку вокруг рисует вызывающий: статья и словарик — свою.
 * Новый query — новый поиск; тот же — нет.
 */
export function useYouglish(YG: YGApi, frame: RefObject<HTMLDivElement | null>, query: { word: string; accent?: string | null }, events: YGEvents = {}) {
    const widget = useRef<YGWidget | null>(null);
    const [caption, setCaption] = useState('');
    const [total, setTotal] = useState<number | null>(null);
    const [speed, setSpeed] = useState(1);
    const speedRef = useRef(speed);
    // Играет ли видео по воле пользователя: нажал ▶ в плеере — новые примеры и слова идут сами, поставил
    // на паузу — стоят. YouGlish без автозапуска останавливает каждый новый ролик, а YouTube на смене ролика
    // шлёт свои паузы — поэтому намерение помнится здесь, а паузы во время смены (changing) не считаются.
    const playing = useRef(false);
    const changing = useRef(false);
    const on = useRef(events);
    on.current = events;

    useEffect(() => {
        // widget.js заменяет свой элемент через outerHTML — поэтому ему отдаётся не узел React, а вложенный.
        const host = frame.current!;
        const el = document.createElement('div');
        el.id = `youglish-${++widgets}`;
        host.append(el);
        const w = new YG.Widget(el.id, {
            components: YOUGLISH_COMPONENTS,
            width: Math.min(YOUGLISH_WIDTH, host.clientWidth),
            // Без автозапуска: статью читают, видео включают сами, когда дошли до него.
            autoStart: 0,
            ...tokenColors(),
            events: {
                onFetchDone: (e: { totalResult: number }) => setTotal(e.totalResult),
                // Новый пример (и новое слово) YouGlish запускает на обычной скорости — выбранная ставится заново.
                onVideoChange: () => {
                    setCaption('');
                    if (speedRef.current !== 1) w.setSpeed(speedRef.current);
                    if (!playing.current) return;
                    // Ролик может быть ещё не готов: play — сразу и ещё раз, когда YouTube его подготовил (5 / -1).
                    changing.current = true;
                    resume();
                },
                onCaptionChange: (e: { caption: string }) => setCaption(e.caption),
                // Состояния — как у плеера YouTube: 1 играет, 2 пауза, 0 конец, -1 / 5 ролик загружен, но не идёт.
                onPlayerStateChange: (e: { state: number }) => {
                    if (e.state === 1) {
                        playing.current = true;
                        changing.current = false;
                        on.current.onPlay?.();
                    } else if (e.state === 2 && !changing.current) {
                        playing.current = false;
                    } else if ((e.state === 5 || e.state === -1) && changing.current) {
                        resume();
                    }
                },
            },
        });
        widget.current = w;
        const resume = () => { try { w.play(); } catch { /* плеер ещё не готов — повторит следующее состояние */ } };
        return () => {
            try { w.close(); } catch { /* виджет уже снят вместе с разметкой */ }
            host.replaceChildren();
            widget.current = null;
        };
    }, [YG, frame]);

    const { word, accent } = query;
    useEffect(() => {
        setCaption('');
        setTotal(null);
        widget.current?.fetch(word, 'english', accent ?? undefined);
    }, [YG, word, accent]);

    const pickSpeed = (s: number) => {
        setSpeed(s);
        speedRef.current = s;
        widget.current?.setSpeed(s);
    };
    return {
        caption, total, speed, pickSpeed,
        previous: () => widget.current?.previous(),
        next: () => widget.current?.next(),
        replay: () => widget.current?.replay(),
        // Пауза снаружи («Убрать», запуск звука) — тоже воля пользователя: следующий пример не пойдёт сам.
        pause: () => {
            playing.current = false;
            changing.current = false;
            try { widget.current?.pause(); } catch { /* плеер ещё не готов */ }
        },
    };
}

/** Субтитр с искомым словом-маркером: класс маркера — у вызывающего. */
export function Caption({ caption, total, markClass }: { caption: string; total: number | null; markClass: string }) {
    return caption
        ? <>{captionParts(caption).map((part, i) => (i % 2 ? <mark key={i} className={markClass}>{part}</mark> : part))}</>
        : <>{total === null ? 'Ищу примеры…' : total === 0 ? 'Примеров не нашлось.' : ''}</>;
}

/**
 * Виджет на список слов (абзац из ссылок YouGlish): переключатель слов в шапке, выбрано первое.
 * Скорость одна на виджет и переживает смену слова и примера.
 */
export function Youglish({ YG, items }: { YG: YGApi; items: YouglishItem[] }) {
    const frame = useRef<HTMLDivElement>(null);
    const [pick, setPick] = useState(0);
    const { caption, total, speed, pickSpeed, previous, next, replay } = useYouglish(YG, frame, items[pick]);
    const found = total !== 0;

    return (
        <div className="yg">
            <div className="yg__bar">
                {items.length > 1 ? (
                    <WordPicker items={items} pick={pick} onPick={setPick} />
                ) : (
                    <span className="yg__word">
                        {items[0].label}
                        {items[0].accent && <sub className="yg__accent">{items[0].accent}</sub>}
                    </span>
                )}
                {/* Управление — одной группой у правого края: не влезло рядом со словами — переносится целиком. */}
                <span className="yg__controls">
                    <button type="button" className="icon-btn" title="Предыдущий пример" aria-label="Предыдущий пример"
                        disabled={!found} onClick={previous}>
                        <Icon name="prev" />
                    </button>
                    <button type="button" className="icon-btn" title="Следующий пример" aria-label="Следующий пример"
                        disabled={!found} onClick={next}>
                        <Icon name="next" />
                    </button>
                    <button type="button" className="icon-btn" title="Ещё раз" aria-label="Ещё раз"
                        disabled={!found} onClick={replay}>
                        <Icon name="regen" />
                    </button>
                    <span className="choice yg__speed" role="radiogroup" aria-label="Скорость">
                        {SPEEDS.map((s) => (
                            <button key={s} type="button" role="radio" aria-checked={speed === s}
                                className={`choice__opt mono${speed === s ? ' choice__opt--on' : ''}`} onClick={() => pickSpeed(s)}>
                                {s}
                            </button>
                        ))}
                    </span>
                </span>
            </div>
            {/* Место — всегда на две строки: субтитры меняются, а виджет не прыгает. Текст прижат вниз, к видео. */}
            <p className={`yg__caption${caption ? '' : ' yg__caption--empty'}`} aria-live="polite">
                <span className="yg__caption-text">
                    <Caption caption={caption} total={total} markClass="yg__mark" />
                </span>
            </p>
            {/* iframe YouGlish, обрезанный по плееру. */}
            <div ref={frame} className="yg__frame" style={{ height: YOUGLISH_VIDEO_HEIGHT }} />
        </div>
    );
}

type Open = { key: number; host: HTMLElement; items: YouglishItem[] };
type Placed = { host: HTMLElement; spec: FieldSpec; gen: number };

/** Поколение мест полей: новая статья — новые узлы, порталы ставятся заново. */
let placings = 0;

/**
 * Статья юнита (catalog-spec.md, «Статья юнита»): HTML готовит на сервере renderArticle. Здесь — только
 * встроенное, которое грузится, когда его место видно (строка раскрыта): видео получает src, на место
 * .article__yg встаёт виджет YouGlish. Раньше — нет: свёрнутых статей на странице десятки, их видео
 * грузились бы все разом, а каждый виджет тратит поиск из дневной квоты YouGlish.
 *
 * Поля ответов (catalog-spec.md, «Поля ответов») — на места .answer, сразу после отрисовки; ответы — answers
 * с сервера, дальше живут здесь (useAnswers). Ответ, поля которого в статье больше нет, — в конце статьи.
 */
export function Article({ html, unitId, answers }: { html: string; unitId: number; answers: Answers }) {
    const box = useRef<HTMLDivElement>(null);
    const [YG, setYG] = useState<YGApi | null>(null);
    const [open, setOpen] = useState<Open[]>([]);
    const [fields, setFields] = useState<Placed[] | null>(null);
    const { values, errors, change, send, put } = useAnswers(unitId, answers);

    // До отрисовки: пустые рамки мест сразу становятся полями, без мигания.
    useLayoutEffect(() => {
        const placed: Placed[] = [];
        const gen = ++placings;
        for (const host of box.current!.querySelectorAll<HTMLElement>('.answer[data-answer]')) {
            const spec = fieldOf(host);
            if (!spec) continue;
            host.replaceChildren();
            placed.push({ host, spec, gen });
        }
        setFields(placed);
    }, [html]);

    useEffect(() => {
        const slots = [...box.current!.querySelectorAll<HTMLElement>('.article__yg, iframe[data-src]')];
        if (!slots.length) return;
        // Свёрнутая строка — высота 0 под overflow: hidden: место не пересекает окно, пока строку не раскроют.
        const io = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting) continue;
                io.unobserve(e.target);
                const host = e.target as HTMLElement;
                if (host instanceof HTMLIFrameElement) {
                    host.src = host.dataset.src!;
                    continue;
                }
                const items = JSON.parse(host.dataset.ygItems ?? '[]') as YouglishItem[];
                if (!items.length) continue;
                loadYouglish().then(
                    (api) => {
                        setYG(api);
                        host.replaceChildren();
                        setOpen((list) => [...list, { key: ++widgets, host, items }]);
                    },
                    (err) => {
                        host.firstElementChild!.textContent = err instanceof Error ? err.message : String(err);
                    },
                );
            }
        }, { threshold: 0.1 });
        slots.forEach((s) => io.observe(s));
        return () => io.disconnect();
    }, [html]);

    return (
        <>
            {/* Статью пишет сам пользователь; сырой HTML в ней renderArticle показывает текстом. */}
            <div ref={box} className="article" dangerouslySetInnerHTML={{ __html: html }} />
            {YG && open.map((o) => createPortal(<Youglish YG={YG} items={o.items} />, o.host, o.key))}
            {fields?.map(({ host, spec, gen }) => createPortal(
                <AnswerField spec={spec} value={values[spec.key] ?? ''} error={errors[spec.key]}
                    change={(v, at) => change(spec.key, v, at)} leave={() => send(spec.key)}
                    unitId={unitId} put={(run) => put(spec.key, run)} />,
                host, `${gen}:${spec.key}`,
            ))}
            {fields && <Orphans values={values} keys={fields.map((f) => f.spec.key)} />}
        </>
    );
}

/**
 * Ответы, полей которых в статье больше нет (ключ переименовали или убрали): не удаляются, а показываются
 * в конце статьи — текстом, фото картинкой; ответ не пропадает от правки статьи.
 */
function Orphans({ values, keys }: { values: Answers; keys: string[] }) {
    const left = Object.entries(values).filter(([k, v]) => v.trim() && !keys.includes(k));
    if (!left.length) return null;
    return (
        <div className="article__orphans">
            <p className="article__orphans-title">Ответы без поля в статье</p>
            <dl>
                {left.map(([k, v]) => (
                    <div key={k}>
                        <dt className="mono">{k}</dt>
                        <dd>{PHOTO_NAME.test(v) ? <img className="answer__img" src={photoUrl(v)} alt={k} /> : v}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}
