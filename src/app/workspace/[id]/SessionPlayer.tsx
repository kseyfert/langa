'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type FocusEvent, type ReactNode } from 'react';
import { domToBlob } from 'modern-screenshot';
import { Article } from '@/components/Article';
import { Icon } from '@/components/Icon';
import { AnyExercise } from '@/components/exercises/AnyExercise';
import { ActionsSlot } from '@/components/exercises/ExerciseActions';
import { PlayerState } from '@/components/exercises/voice';
import type { ExerciseView } from '@/server/tasks';
import { nextSessionExercise, prepareNextExercise, sessionSummary, type Warmup } from '@/app/actions';
import { PLANNER_CONFIG } from '@/server/learner/planner';
import { SessionSummary } from './SessionSummary';
import { focusQuietly } from '@/components/focusQuietly';
import './SessionPlayer.css';

const TIMES = PLANNER_CONFIG.SESSION_OPTIONS;
const DEFAULT_MIN = 15;
// Уход со вкладки или из окна ставит сессию на паузу. Вернулся быстрее AUTO_RESUME_MS — пауза
// снимается сама (заглянул в словарь), дольше — только вручную: таймером или ▶ на слое паузы.
const AUTO_PAUSE = true;
const AUTO_RESUME_MS = 60_000;

// Длительность запоминается в браузере — удобство, а не данные. Своя у каждой области: на грамматику
// и на лексику обычно уходит разное время. Своей ещё нет — общая из прежних версий (одна на все области).
const OLD_MIN_KEY = 'langa:session-min';
const minKey = (workspaceId: number) => `${OLD_MIN_KEY}:${workspaceId}`;
const readMin = (workspaceId: number) => {
    try {
        const valid = (v: string | null) => (TIMES as readonly number[]).includes(Number(v)) ? Number(v) : null;
        return valid(localStorage.getItem(minKey(workspaceId))) ?? valid(localStorage.getItem(OLD_MIN_KEY)) ?? DEFAULT_MIN;
    } catch { return DEFAULT_MIN; }
};
const saveMin = (workspaceId: number, m: number) => {
    try { localStorage.setItem(minKey(workspaceId), String(m)); } catch { /* без памяти — не страшно */ }
};

/** warmup — статья юнита для разминки перед заданием (первое по юниту за сегодня); null — без разминки. */
type Current = { exercise: ExerciseView; targetName: string; warmup: Warmup | null };
type Summary = Awaited<ReturnType<typeof sessionSummary>>;
type Mark = 'ok' | 'bad' | 'skip';
/** Отметка в ряду ответов — с заданием: засчитанное оспаривание меняет отметку именно его, даже после «Дальше». */
type Marked = { id: number; mark: Mark };

/** Время без знака: просроченное видно по красному таймеру. */
function clock(sec: number) {
    const a = Math.abs(sec);
    return `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
}

/**
 * Прокрутка, прижимающая к верху окна экран с плеером — от заголовка области, а не
 * от рамки: так видно, где ты. Экран — родитель плеера, он начинается с заголовка.
 * Своя, а не scroll-behavior: та плавная для переходов по якорю и для смены задания слишком медленная.
 */
function pinToTop(player: HTMLElement) {
    const el = player.parentElement ?? player;
    // Кадр спустя: прошлое задание уже убрано, и если страница укоротилась, браузер успел поправить прокрутку.
    requestAnimationFrame(() => {
        const from = window.scrollY;
        const to = from + el.getBoundingClientRect().top;
        const go = (y: number) => window.scrollTo({ top: y, behavior: 'instant' });
        if (Math.abs(to - from) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return go(to);
        const t0 = performance.now();
        const step = (t: number) => {
            const p = Math.min(1, (t - t0) / 220);
            go(from + (to - from) * (1 - (1 - p) ** 3));
            if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    });
}

// Фокус на кнопку — focusQuietly, без прокрутки к ней: autoFocus дотягивал бы окно до низа рамки
// мимо pinToTop. Функция вне компонента — чтобы ref не менялся и фокус ставился один раз, при появлении.

const PLAY = <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.4v11.2L13.2 8z" /></svg>;
const PAUSE = <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11" rx="1" /><rect x="9.5" y="2.5" width="3" height="11" rx="1" /></svg>;

/**
 * Плеер сессии: до старта — полоска с ▶ и длительностью, на старте рамка
 * раскрывается и задания идут одно за другим в ней. Время не обрывает задание: таймер
 * краснеет и считает дальше, а следующее задание после этого уже не берётся —
 * сессия заканчивается финальным экраном.
 */
export function SessionPlayer({ workspaceId }: { workspaceId: number }) {
    const [min, setMin] = useState(DEFAULT_MIN);
    const [endAt, setEndAt] = useState<number | null>(null);
    const [now, setNow] = useState(0);
    // Когда поставлена пауза; null — время идёт. При снятии конец сессии сдвигается на простой.
    const [pausedAt, setPausedAt] = useState<number | null>(null);
    // Пауза поставлена уходом со вкладки, а не вручную: только такую снимает возврат.
    const autoPaused = useRef(false);
    // Идёт вопрос браузера о доступе к микрофону: его окно уводит фокус, но со страницы никто не ушёл.
    const holding = useRef(0);
    const [over, setOver] = useState(false);
    const [current, setCurrent] = useState<Current | null>(null);
    // Идёт разминка: вместо задания — статья его юнита и «Готов». Только интерфейс: в базу ничего не пишется.
    const [warming, setWarming] = useState(false);
    const [done, setDone] = useState<boolean | null>(null);
    const [marks, setMarks] = useState<Marked[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [loading, startLoading] = useTransition();
    const [open, setOpen] = useState(false);
    // Высота, с которой рамка едет при раскрытии/сворачивании; null — не едет.
    const [anim, setAnim] = useState<{ kind: 'open' | 'close'; from: number } | null>(null);
    const box = useRef<HTMLElement>(null);
    // Номер сессии: ответ, пришедший после «Завершить», к новой сессии не относится.
    const run = useRef(0);
    // Нижняя полоса, куда задание выносит свои кнопки; state, а не ref — чтобы задание перерисовалось, когда она появится.
    const [slot, setSlot] = useState<HTMLDivElement | null>(null);
    // Задания сессии по порядку показа — для итога.
    const seen = useRef<number[]>([]);
    const [summary, setSummary] = useState<Summary | null>(null);

    // Из localStorage — после монтирования: на сервере его нет, иначе разойдётся гидратация.
    useEffect(() => setMin(readMin(workspaceId)), [workspaceId]);

    const paused = pausedAt != null;
    const running = endAt != null && !paused;
    useEffect(() => {
        if (!running) return;
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [running]);

    const left = endAt == null ? 0 : Math.round((endAt - (pausedAt ?? now)) / 1000);

    // Автопауза — только пока время идёт: после его конца пауза уже ничего не значит.
    useEffect(() => {
        if (!AUTO_PAUSE || !running || over) return;
        const pause = () => {
            if (endAt == null || Date.now() >= endAt || holding.current > 0) return;
            autoPaused.current = true;
            setPausedAt(Date.now());
        };
        const onHide = () => document.hidden && pause();
        // Клик во встроенный плеер (YouGlish, видео статьи) — тоже blur окна, но страница не покинута.
        // activeElement становится iframe не сразу в обработчике — поэтому проверка на следующем такте.
        const onBlur = () => setTimeout(() => {
            if (!(document.activeElement instanceof HTMLIFrameElement)) pause();
        });
        // blur — переход в другое окно, visibilitychange — во вкладку или свёрнутое окно.
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onHide);
        return () => {
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onHide);
        };
    }, [running, over, endAt]);

    // Держим, пока вопрос о микрофоне открыт, и чуть после: blur проверяется на следующем такте,
    // а возврат фокуса после ответа приходит не сразу.
    const hold = useCallback((p: Promise<unknown>) => {
        holding.current += 1;
        const done = () => setTimeout(() => { holding.current -= 1; }, 500);
        p.then(done, done);
    }, []);
    const playerState = useMemo(() => ({ inPlayer: true, paused, hold }), [paused, hold]);

    // Итог копирования на месте значка; null — обычный значок.
    const [copied, setCopied] = useState<'ok' | 'cancel' | null>(null);
    // Плеер картинкой в буфер. Promise прямо в ClipboardItem: Safari пускает в буфер
    // только в самом обработчике клика, а снимок готовится дольше.
    const copyShot = () => {
        if (!box.current) return;
        const png = domToBlob(box.current, {
            scale: window.devicePixelRatio,
            filter: (n) => !(n instanceof Element && n.classList.contains('player__copy')),
        });
        navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
            .then(() => setCopied('ok'), () => setCopied('cancel'))
            .finally(() => setTimeout(() => setCopied(null), 1000));
    };
    // Одна и та же кнопка в задании и на экране итога: левый нижний угол тела рамки.
    const copyButton = (
        <span className={`player__copy${copied ? ' player__copy--done' : ''}`}>
            <button type="button" className="icon-btn" onClick={copyShot} tabIndex={-1}
                title={copied === 'cancel' ? 'Не скопировалось' : 'Скопировать картинкой'} aria-label="Скопировать плеер картинкой">
                <Icon name={copied ?? 'copy'} />
            </button>
        </span>
    );

    // Последний фокус в задании и нижней полосе: слой паузы (inert) снимает его, после паузы он
    // возвращается на место. Запоминается заранее, а не в миг паузы: клик по таймеру уводит фокус на таймер.
    const lastFocus = useRef<HTMLElement | null>(null);
    const rememberFocus = (e: FocusEvent) => { if (e.target instanceof HTMLElement) lastFocus.current = e.target; };
    useEffect(() => {
        const el = lastFocus.current;
        if (!paused && el?.isConnected) focusQuietly(el);
    }, [paused]);

    const togglePause = () => {
        autoPaused.current = false;
        if (pausedAt == null) return setPausedAt(Date.now());
        const idle = Date.now() - pausedAt;
        setEndAt((e) => e == null ? e : e + idle);
        setPausedAt(null);
    };

    // Возврат на вкладку: автопауза короче минуты снимается сама. Ждём и видимости, и фокуса —
    // при переключении вкладок они приходят по очереди, снять паузу надо на втором.
    useEffect(() => {
        if (pausedAt == null || !autoPaused.current) return;
        const back = () => {
            if (document.hidden || !document.hasFocus() || !autoPaused.current) return;
            if (Date.now() - pausedAt < AUTO_RESUME_MS) togglePause();
            else autoPaused.current = false;
        };
        window.addEventListener('focus', back);
        document.addEventListener('visibilitychange', back);
        return () => {
            window.removeEventListener('focus', back);
            document.removeEventListener('visibilitychange', back);
        };
    });

    // Пауза с клавиатуры. Esc — потому что ничего не печатает и жмётся прямо из поля ответа.
    // Снять паузу — ещё пробелом и Enter: задание под слоем inert, печатать некуда.
    // Те же границы, что у таймера: до первого задания и после конца времени — ничего.
    useEffect(() => {
        if (endAt == null || over) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
            // Пробел и Enter на кнопке в фокусе — её собственное нажатие (таймер, ▶, «Завершить»).
            const onButton = e.target instanceof HTMLButtonElement;
            const resume = paused && (e.key === 'Escape' || (!onButton && (e.key === ' ' || e.key === 'Enter')));
            const pause = !paused && e.key === 'Escape' && left >= 0;
            if (!resume && !pause) return;
            e.preventDefault();
            togglePause();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    // Сброс прошлого задания — до перехода, а не внутри него: обновления в
    // async-переходе применяются только по его окончании, и старая оценка висела бы всю загрузку.
    const clear = () => {
        setError(null);
        setCurrent(null);
        setWarming(false);
        setDone(null);
    };

    const resize = (kind: 'open' | 'close') => {
        setAnim({ kind, from: box.current?.offsetHeight ?? 0 });
        setOpen(kind === 'open');
    };

    /**
     * Показать задание и сразу заготовить следующее: пока решается это,
     * сервер составляет то, что планировщик дал бы дальше.
     */
    const show = (c: Current) => {
        seen.current.push(c.exercise.id);
        setCurrent(c);
        setWarming(c.warmup != null);
        void prepareNextExercise(workspaceId);
    };

    const fetchNext = () => {
        const id = run.current;
        startLoading(async () => {
            const res = await nextSessionExercise(workspaceId);
            if (id !== run.current) return;
            if (!res.ok) return setError(res.error);
            show({ exercise: res.exercise, targetName: res.targetName, warmup: res.warmup });
        });
    };

    // Новый номер сессии: задание, которое ещё составляется, на экран итога уже не попадёт.
    const end = () => {
        const id = ++run.current;
        setOver(true);
        setSummary(null);
        void sessionSummary([...seen.current]).then((res) => id === run.current && setSummary(res));
    };

    /** Следующее задание — или конец сессии, если время уже вышло. */
    const advance = () => {
        clear();
        if (box.current) pinToTop(box.current);
        if (endAt != null && Date.now() > endAt) return end();
        fetchNext();
    };

    // Таймер идёт с первого задания, а не с нажатия: составление первого — не время сессии.
    // Нет заданий — рамка сворачивается обратно, и причина видна в полоске.
    const start = () => {
        const id = run.current;
        setError(null);
        setMarks([]);
        seen.current = [];
        resize('open');
        if (box.current) pinToTop(box.current);
        startLoading(async () => {
            const res = await nextSessionExercise(workspaceId);
            if (id !== run.current) return;
            if (!res.ok) {
                resize('close');
                return setError(res.error);
            }
            show({ exercise: res.exercise, targetName: res.targetName, warmup: res.warmup });
            setEndAt(Date.now() + min * 60_000);
        });
    };

    /** Разминка прочитана — задание; окно — к верху экрана, как при каждом следующем задании. */
    const ready = () => {
        setWarming(false);
        if (box.current) pinToTop(box.current);
    };

    // «Готов» с клавиатуры — Enter откуда угодно, кроме кнопок и полей (у них Enter свой: виджет YouGlish в статье).
    // После обработчика паузы: на паузе Enter снимает её, а не завершает разминку.
    useEffect(() => {
        if (!warming || paused) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Enter' || e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.target instanceof HTMLElement && e.target.closest('button, input, textarea, select, a, [contenteditable]')) return;
            e.preventDefault();
            ready();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    const skip = () => {
        if (current && done == null) setMarks((m) => [...m, { id: current.exercise.id, mark: 'skip' }]);
        advance();
    };

    const onDone = (ok: boolean) => {
        setDone(ok);
        // Разбор меняет высоту задания — окно возвращается туда же, где было при показе.
        if (box.current) pinToTop(box.current);
        if (current) setMarks((m) => [...m, { id: current.exercise.id, mark: ok ? 'ok' : 'bad' }]);
        // Ответ мог поменять план (побочная ошибка поднимает другой юнит) — заготовить заново.
        // Время вышло — следующего задания не будет.
        if (endAt != null && Date.now() <= endAt) void prepareNextExercise(workspaceId);
    };

    // Задание на экране и конец сессии сейчас — для ответа судьи, пришедшего после «Дальше» или паузы:
    // замыкание того рендера, где нажали «Оспорить», видит старые значения.
    const currentId = useRef<number | null>(null);
    currentId.current = current?.exercise.id ?? null;
    const live = useRef({ endAt, over });
    live.current = { endAt, over };

    // «Дальше»: фокус на нём при появлении и после «Оспорить» — та кнопка исчезает, и без этого
    // Enter больше ничего не нажимал бы. Колбэк стабильный: иначе фокус ставился бы на каждой перерисовке.
    const nextButton = useRef<HTMLButtonElement | null>(null);
    const bindNext = useCallback((el: HTMLButtonElement | null) => {
        nextButton.current = el;
        focusQuietly(el);
    }, []);

    /**
     * Оспоренный пункт засчитан: отметка задания id и, если оно ещё на экране, вердикт нижней полосы.
     * Без прокрутки и новой отметки — это не новый ответ. План мог измениться — заготовить заново,
     * пока сессия идёт и время не вышло; после её конца отметок этого задания уже нет.
     */
    const regrade = (id: number, ok: boolean) => {
        setMarks((m) => m.map((x) => (x.id === id && x.mark !== 'skip' ? { ...x, mark: ok ? 'ok' : 'bad' } : x)));
        if (currentId.current === id) setDone((d) => (d == null ? d : ok));
        const { endAt: end, over: ended } = live.current;
        if (!ended && end != null && Date.now() <= end) void prepareNextExercise(workspaceId);
    };

    const finish = () => {
        run.current++;
        resize('close');
        clear();
        setEndAt(null);
        setPausedAt(null);
        setOver(false);
        setMarks([]);
        setSummary(null);
    };

    // «Завершить» посреди сессии — тоже через итог; не было ни одного задания — итогу не из чего быть.
    const stop = () => (seen.current.length ? end() : finish());

    const pick = (m: number) => {
        setMin(m);
        saveMin(workspaceId, m);
    };

    const frame = (cls: string, children: ReactNode) => (
        <section ref={box} aria-label="Сессия" data-widget-anchor
            className={`player ${cls}${anim ? ` player--${anim.kind === 'open' ? 'opening' : 'closing'}` : ''}`}
            style={anim ? ({ '--from': `${anim.from}px` } as CSSProperties) : undefined}
            onAnimationEnd={(e) => e.target === e.currentTarget && setAnim(null)}>
            {children}
        </section>
    );

    if (!open) {
        return frame('player--strip', <>
            <button type="button" className="player__play" aria-label={`Начать сессию на ${min} минут`} onClick={start} disabled={anim != null}>
                {PLAY}
            </button>
            <div className="seg" style={{ '--i': TIMES.indexOf(min as (typeof TIMES)[number]) } as CSSProperties}
                role="radiogroup" aria-label="Длительность сессии">
                <span className="seg__thumb" />
                {TIMES.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={t === min}
                        className={`seg__opt${t === min ? ' seg__opt--on' : ''}`} onClick={() => pick(t)}>
                        {t}<small>мин</small>
                    </button>
                ))}
            </div>
            {error && <p className="error player__error">{error}</p>}
        </>);
    }

    if (over) {
        return frame('player--over', <>
            <div className="player__body">
                {summary == null ? (
                    <span className="player__wait" role="status" aria-label="Считаю итог…" />
                ) : summary.ok ? (
                    <SessionSummary count={summary.count} units={summary.units} />
                ) : (
                    <p className="error">{summary.error}</p>
                )}
                {summary?.ok && copyButton}
            </div>
            <div className="player__bottom">
                <button type="button" className="player__next" onClick={finish} ref={focusQuietly}>Завершить</button>
            </div>
        </>);
    }

    // До первого задания таймер стоит на полном времени: отсчёт начнётся с него.
    const shown = endAt == null ? min * 60 : left;

    return frame('', <>
            <div className="player__top">
                {/* Таймер — он же кнопка паузы. До первого задания ставить на паузу нечего, а после конца времени — незачем. */}
                <button type="button" className={`player__timer${shown < 0 ? ' player__timer--over' : ''}${paused ? ' player__timer--paused' : ''}`}
                    onClick={togglePause} disabled={endAt == null || shown < 0} aria-pressed={paused} title={paused ? 'Продолжить — Esc' : 'Пауза — Esc'}
                    aria-label={`Пауза, ${shown < 0 ? 'сверх времени' : 'осталось'} ${clock(shown)}`}>
                    <span className="player__timer-ic"><i />{PAUSE}{PLAY}</span>{clock(shown)}
                </button>
                <div className="player__trail" aria-label="Ответы">
                    {marks.map((m, i) => <span key={i} className={`player__mark player__mark--${m.mark}`} />)}
                    {current && done == null && <span className="player__mark player__mark--now" />}
                </div>
                <button type="button" className="player__finish" onClick={stop}>Завершить</button>
            </div>

            <div className="player__body" inert={paused} onFocus={rememberFocus}>
                {loading ? (
                    <span className="player__wait" role="status" aria-label="Составляю задание…" />
                ) : error ? (
                    <p className="error">{error}</p>
                ) : current && warming ? (
                    <div className="player__exercise player__warmup">
                        <p className="player__unit">Разминка · {current.targetName}</p>
                        <Article html={current.warmup!.html} unitId={current.warmup!.unitId} answers={current.warmup!.answers} />
                    </div>
                ) : current && (
                    <div className="player__exercise">
                        <p className="player__unit">{current.targetName}</p>
                        <ActionsSlot.Provider value={slot}>
                            <PlayerState.Provider value={playerState}>
                                <AnyExercise key={current.exercise.id} exercise={current.exercise} targetName={current.targetName} onDone={onDone}
                                    onRegrade={(ok) => regrade(current.exercise.id, ok)} onDispute={() => focusQuietly(nextButton.current)} />
                            </PlayerState.Provider>
                        </ActionsSlot.Provider>
                    </div>
                )}
                {current && !loading && copyButton}
            </div>

            <div className={`player__bottom${done == null ? '' : done ? ' player__bottom--ok' : ' player__bottom--bad'}`} inert={paused} onFocus={rememberFocus}>
                {warming && !loading ? (
                    <button type="button" className="player__next player__ready" onClick={ready} ref={focusQuietly} title="Готов — Enter">Готов</button>
                ) : done == null ? (
                    (current || error) && !loading && <button type="button" className="player__skip" onClick={skip}>Пропустить</button>
                ) : (
                    <b className="player__verdict" role="status">{done ? 'Верно' : 'Не совсем'}</b>
                )}
                {/* Сюда задание выносит свои кнопки: «Проверить», счётчик, «Показать разбор». */}
                <div ref={setSlot} className="player__slot" />
                {done != null && (
                    <button type="button" className="player__next" onClick={advance} ref={bindNext}>
                        {left < 0 ? 'Закончить' : 'Дальше'}
                    </button>
                )}
            </div>
            {/* Крупная ▶ посередине — чтобы не целиться в маленький таймер. */}
            {paused && (
                <div className="player__veil" data-veil>
                    <button type="button" className="player__play" onClick={togglePause} aria-label="Продолжить сессию">{PLAY}</button>
                </div>
            )}
    </>);
}
