'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { saveArticleAnswer } from '@/app/actions';
import { PHOTO_NAME, photoUrl, type Answers } from '@/server/catalog/article';
import { preparePhoto } from './photoPrep';
import { countLabel } from './wordCount';

// Поля ответов в статье юнита (catalog-spec.md, «Поля ответов»; вид — design.md, «Статья юнита»). Места полей
// ставит renderArticle, поля — Article.tsx порталами. Ответы не проверяются и никуда не идут: только сохраняются.

/** Пауза в наборе, после которой ответ сохраняется сам. */
const SAVE_AFTER_MS = 800;
/** Одна статья юнита бывает на странице дважды (разминка и строка каталога) — набранное в одной видно в другой. */
const SYNC = 'article-answer';
type Sync = { unitId: number; key: string; value: string; from: number };

let instances = 0;

/** Дождаться сохранения ответов статьи юнита: true — всё сохранено. Регистрирует каждая статья на странице. */
type Settle = () => Promise<boolean>;
const settlers = new Map<number, Set<Settle>>();

/**
 * Сохранить набранное во всех статьях юнита на странице и дождаться ответа сервера (экспорт в PDF берёт
 * ответы из базы). false — что-то не сохранилось: ошибка видна у поля.
 */
export async function settleAnswers(unitId: number): Promise<boolean> {
    const all = [...(settlers.get(unitId) ?? [])];
    return (await Promise.all(all.map((s) => s()))).every(Boolean);
}

export type FieldSpec =
    | { kind: 'line'; key: string }
    | { kind: 'choice'; key: string; options: string[] }
    | { kind: 'area'; key: string; hint: string }
    | { kind: 'wide'; key: string; hint: string }
    | { kind: 'photo'; key: string; hint: string };

/** Поле из места, которое поставил renderArticle; не того вида — null. */
export function fieldOf(host: HTMLElement): FieldSpec | null {
    const key = host.dataset.answer;
    if (!key) return null;
    switch (host.dataset.kind) {
        case 'line': return { kind: 'line', key };
        case 'area':
        case 'wide':
        case 'photo': return { kind: host.dataset.kind, key, hint: host.dataset.hint ?? '' };
        case 'choice': {
            let options: unknown;
            try { options = JSON.parse(host.dataset.options ?? '[]'); } catch { return null; }
            return Array.isArray(options) && options.every((o) => typeof o === 'string') ? { kind: 'choice', key, options } : null;
        }
    }
    return null;
}

/**
 * Ответы статьи и их сохранение: само — после паузы в наборе, при уходе с поля, при размонтировании («Готов»
 * на разминке) и уходе со страницы. Ответ с сервера не затирает набранное: пришедшие позже пропсы (обновление
 * страницы) добавляют только ключи, которых здесь ещё нет. Ошибка — у поля, текст остаётся.
 */
export function useAnswers(unitId: number, initial: Answers) {
    const [values, setValues] = useState<Answers>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const now = useRef<Answers>({ ...initial });
    const saved = useRef<Answers>({ ...initial });
    const timers = useRef(new Map<string, number>());
    /** Сохранения в пути: ключ → обещание (true — сохранилось). */
    const busy = useRef(new Map<string, Promise<boolean>>());
    /** Ключи, чьё последнее сохранение не прошло (для settleAnswers; на экране — errors). */
    const errorsNow = useRef(new Set<string>());
    const self = useRef(0);
    if (!self.current) self.current = ++instances;

    // Обновление страницы с сервера: новых ключей добавить, набранного не трогать.
    useEffect(() => {
        const fresh = Object.entries(initial).filter(([k]) => !(k in now.current));
        if (!fresh.length) return;
        for (const [k, v] of fresh) {
            now.current[k] = v;
            saved.current[k] = v;
        }
        setValues({ ...now.current });
    }, [initial]);

    const send = useCallback((key: string): Promise<boolean> => {
        const t = timers.current.get(key);
        if (t) clearTimeout(t);
        timers.current.delete(key);
        const value = now.current[key] ?? '';
        const going = busy.current.get(key);
        if (going) return going;
        if (value === (saved.current[key] ?? '')) return Promise.resolve(!errorsNow.current.has(key));
        const p: Promise<boolean> = saveArticleAnswer(unitId, key, value).then(
            (res) => res.ok ? null : res.error,
            (e: unknown) => (e instanceof Error ? e.message : 'Не сохранилось'),
        ).then((error) => {
            busy.current.delete(key);
            if (!error) saved.current[key] = value;
            if (error) errorsNow.current.add(key);
            else errorsNow.current.delete(key);
            setErrors((m) => {
                if (!error && !(key in m)) return m;
                const next = { ...m };
                if (error) next[key] = error;
                else delete next[key];
                return next;
            });
            // Пока сохранялось, набрали ещё — сохранить и это; после ошибки — ждать следующей правки.
            if (!error && (now.current[key] ?? '') !== value) return send(key);
            return !error;
        });
        busy.current.set(key, p);
        return p;
    }, [unitId]);

    const flushAll = useCallback(async () => {
        const all = await Promise.all(Object.keys(now.current).map((key) => send(key)));
        return all.every(Boolean);
    }, [send]);

    // Экспорт в PDF ждёт сохранения (settleAnswers).
    useEffect(() => {
        const set = settlers.get(unitId) ?? new Set<Settle>();
        settlers.set(unitId, set);
        set.add(flushAll);
        return () => {
            set.delete(flushAll);
            if (!set.size) settlers.delete(unitId);
        };
    }, [unitId, flushAll]);

    /**
     * Ответ, который сохраняет не send, а сам run (фото: файл уходит своим запросом, ответ — имя файла). Пока
     * идёт — в busy: экспорт в PDF его дождётся. Ошибка — текстом в результате (null — сохранилось).
     */
    const put = useCallback((key: string, run: () => Promise<string>): Promise<string | null> => {
        const p = run().then(
            (value) => {
                now.current[key] = value;
                saved.current[key] = value;
                setValues((v) => ({ ...v, [key]: value }));
                window.dispatchEvent(new CustomEvent<Sync>(SYNC, { detail: { unitId, key, value, from: self.current } }));
                return null;
            },
            (e: unknown) => (e instanceof Error ? e.message : 'Не сохранилось'),
        );
        const done = p.then((error) => { busy.current.delete(key); return !error; });
        busy.current.set(key, done);
        return p;
    }, [unitId]);

    const change = useCallback((key: string, value: string, at: 'pause' | 'now') => {
        now.current[key] = value;
        setValues((v) => ({ ...v, [key]: value }));
        window.dispatchEvent(new CustomEvent<Sync>(SYNC, { detail: { unitId, key, value, from: self.current } }));
        const t = timers.current.get(key);
        if (t) clearTimeout(t);
        if (at === 'now') send(key);
        else timers.current.set(key, window.setTimeout(() => send(key), SAVE_AFTER_MS));
    }, [unitId, send]);

    // Та же статья в другом месте страницы набрала ответ — показать; сохраняет она.
    useEffect(() => {
        const on = (e: Event) => {
            const d = (e as CustomEvent<Sync>).detail;
            if (d.unitId !== unitId || d.from === self.current) return;
            now.current[d.key] = d.value;
            saved.current[d.key] = d.value;
            setValues((v) => ({ ...v, [d.key]: d.value }));
        };
        window.addEventListener(SYNC, on);
        return () => window.removeEventListener(SYNC, on);
    }, [unitId]);

    // Уход со страницы и размонтирование — сохранить всё несохранённое.
    useEffect(() => {
        const leave = () => { void flushAll(); };
        window.addEventListener('pagehide', leave);
        return () => {
            window.removeEventListener('pagehide', leave);
            leave();
        };
    }, [flushAll]);

    return { values, errors, change, send, put };
}

type FieldProps = {
    spec: FieldSpec; value: string; error: string | undefined; change: (v: string, at: 'pause' | 'now') => void; leave: () => void;
    /** Фото: сохранить ответ своим запросом (useAnswers.put) — unitId нужен для адреса. */
    unitId: number; put: (run: () => Promise<string>) => Promise<string | null>;
};

/** Ошибка сохранения у поля: коротко, полный текст — в подсказке. */
function Failed({ error }: { error: string | undefined }) {
    return error ? <span className="answer__error" role="alert" title={error}>Не сохранилось</span> : null;
}

/** Высоту по тексту браузер держит сам (field-sizing: content в Article.css): без замеров — без дрожи. */
const sizesItself = () => typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

/**
 * Высота поля по тексту там, где нет field-sizing: при наборе и при смене ширины. Высота «auto» на миг
 * укорачивает страницу, и окно прыгает — прокрутка возвращается на место.
 */
function useGrow(value: string) {
    const ref = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || sizesItself()) return;
        const fit = () => {
            const y = window.scrollY;
            el.style.height = 'auto';
            el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
            if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
        };
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [value]);
    return ref;
}

/**
 * Многострочное поле («input ключ»): заметки и эссе; высота растёт с текстом. Счётчик «слова · символы» —
 * в правом нижнем углу внутри поля: место под него у поля есть всегда, и ничего не сдвигается при наборе.
 */
function Area({ spec, value, error, change, leave }: FieldProps & { spec: { kind: 'area' } }) {
    const ref = useGrow(value);
    const count = countLabel(value);
    return (
        <>
            <span className="answer__box">
                <textarea ref={ref} className="input answer__area answer__area--counted" rows={3} value={value} placeholder={spec.hint || undefined}
                    aria-label={spec.hint || 'Ответ'} onChange={(e) => change(e.target.value, 'pause')} onBlur={leave} />
                {count && <span className="answer__count mono" title={count.full} aria-label={count.full}>{count.short}</span>}
            </span>
            <Failed error={error} />
        </>
    );
}

/**
 * Ответ в одно предложение («line ключ») во всю ширину: высота в строку, длинный переносится, и поле растёт —
 * текст не прячется за край. Переносов в ответе нет: Enter ничего не делает, вставленные — пробелы.
 */
function Wide({ spec, value, error, change, leave }: FieldProps & { spec: { kind: 'wide' } }) {
    const ref = useGrow(value);
    return (
        <>
            <textarea ref={ref} className="input answer__area answer__wide" rows={1} value={value} placeholder={spec.hint || undefined}
                aria-label={spec.hint || 'Ответ'} onChange={(e) => change(e.target.value.replace(/\r\n?|\n/g, ' '), 'pause')} onBlur={leave}
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
            <Failed error={error} />
        </>
    );
}

/** Ответ маршрута фото: имя файла или ошибка текстом. */
async function photoRequest(unitId: number, key: string, body: Blob | null): Promise<string> {
    const res = await fetch(`/api/units/${unitId}/photos/${encodeURIComponent(key)}`, body
        ? { method: 'PUT', body, headers: { 'Content-Type': 'image/jpeg' } }
        : { method: 'DELETE' });
    const data = await res.json().catch(() => null) as { name?: string; error?: string } | null;
    if (!res.ok || typeof data?.name !== 'string') throw new Error(data?.error ?? `Сервер ответил ${res.status}`);
    return data.name;
}

/** Первый файл-картинка из перетаскивания или вставки. */
function imageOf(list: DataTransfer | null): File | null {
    if (!list) return null;
    const files = [...list.files];
    if (!files.length) for (const it of list.items ?? []) if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); }
    return files.find((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)) ?? files[0] ?? null;
}

/**
 * Фото («photo ключ»): выбрать файл, перетащить или вставить из буфера (поле в фокусе). Браузер уменьшает
 * снимок и пересохраняет в JPEG (photoPrep), файл уходит своим запросом, ответ — имя файла. Есть фото —
 * «Заменить» и «Убрать». Пока грузится — строка со спиннером; ошибка — текстом у поля.
 */
function Photo({ spec, value, unitId, put }: FieldProps & { spec: { kind: 'photo' } }) {
    const pick = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState<'load' | 'drop' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [over, setOver] = useState(false);
    const name = PHOTO_NAME.test(value) ? value : '';

    const take = async (file: File | null) => {
        if (!file || busy) return;
        setError(null);
        setBusy('load');
        try {
            const jpeg = await preparePhoto(file);
            setError(await put(() => photoRequest(unitId, spec.key, jpeg)));
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(null);
        }
    };
    const drop = async () => {
        setError(null);
        setBusy('drop');
        setError(await put(() => photoRequest(unitId, spec.key, null)));
        setBusy(null);
    };

    return (
        <div className={`answer__photo${over ? ' answer__photo--over' : ''}${name ? ' answer__photo--full' : ''}`}
            tabIndex={0} aria-label={spec.hint || 'Фото'} aria-busy={!!busy}
            onPaste={(e) => { const f = imageOf(e.clipboardData); if (f) { e.preventDefault(); void take(f); } }}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
            onDrop={(e) => { e.preventDefault(); setOver(false); void take(imageOf(e.dataTransfer)); }}>
            <input ref={pick} type="file" accept="image/*" hidden
                onChange={(e) => { void take(e.target.files?.[0] ?? null); e.target.value = ''; }} />
            {name && <img className="answer__img" src={photoUrl(name)} alt={spec.hint || 'Фото'} />}
            {!name && spec.hint && <span className="answer__photo-hint">{spec.hint}</span>}
            <span className="answer__photo-bar">
                {busy ? (
                    <span className="muted answer__photo-wait"><span className="spinner" aria-hidden="true" />{busy === 'load' ? 'Загружаю фото…' : 'Убираю…'}</span>
                ) : name ? (
                    <>
                        <button type="button" className="btn btn--quiet" onClick={() => pick.current?.click()}>Заменить</button>
                        <button type="button" className="btn btn--quiet" onClick={() => void drop()}>Убрать</button>
                    </>
                ) : (
                    <>
                        <button type="button" className="btn" onClick={() => pick.current?.click()}>Выбрать фото</button>
                        <span className="muted">или перетащи сюда, или вставь из буфера</span>
                    </>
                )}
            </span>
            {error && <span className="answer__error" role="alert">{error}</span>}
        </div>
    );
}

export function AnswerField(props: FieldProps) {
    const { spec, value, error, change, leave } = props;
    if (spec.kind === 'photo') return <Photo {...props} spec={spec} />;
    if (spec.kind === 'area') return <Area {...props} spec={spec} />;
    if (spec.kind === 'wide') return <Wide {...props} spec={spec} />;
    if (spec.kind === 'choice') {
        return (
            <>
                <span className="choice answer__choice" role="radiogroup" aria-label="Вариант">
                    {spec.options.map((o) => (
                        // Выбранный ещё раз — выбор снимается.
                        <button key={o} type="button" role="radio" aria-checked={value === o}
                            className={`choice__opt choice__opt--speak${value === o ? ' choice__opt--on' : ''}`}
                            onClick={() => change(value === o ? '' : o, 'now')}>
                            {o}
                        </button>
                    ))}
                </span>
                <Failed error={error} />
            </>
        );
    }
    return (
        <>
            {/* size — ширина по тексту, где нет field-sizing: content. */}
            <input type="text" className="input answer__line" value={value} size={Math.max(6, value.length + 1)}
                aria-label="Ответ" autoComplete="off" spellCheck={false}
                onChange={(e) => change(e.target.value, 'pause')} onBlur={leave}
                // Enter в поле ничего не завершает: ни разминку, ни форму.
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
            <Failed error={error} />
        </>
    );
}
