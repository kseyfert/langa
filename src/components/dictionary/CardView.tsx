'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Caption, loadYouglish, useYouglish, type YGApi } from '@/components/Article';
import { Icon } from '@/components/Icon';
import type { MarkKind } from '@/server/dictionary/journal';
import { locate } from '@/server/dictionary/locate';
import type { Entry, EntryType, NewEntry } from '@/server/dictionary/types';
import { onVideoPlay, registerVideo, toggleSound, useSound } from './sound';

export const TYPE_RU: Record<EntryType, string> = {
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

export type Sound = { source: 'wiktionary' | 'merriam-webster' | 'piper'; accent: 'uk' | 'us'; url: string };

/** Звук сохранённой записи — по id: файла в кэше может не быть, сервер сделает его по описанию. */
export const entrySounds = (e: Entry): Sound[] => e.audio.map((a, i) => ({ source: a.source, accent: a.accent, url: `/api/dictionary/entry/${e.id}/audio/${i}` }));

const SOURCE_NAME: Record<Sound['source'], string> = { wiktionary: 'UK', 'merriam-webster': 'US', piper: 'UK синтез' };
const SOURCE_TITLE: Record<Sound['source'], string> = {
    wiktionary: 'Wiktionary, британская запись',
    'merriam-webster': 'Merriam-Webster, американская запись',
    piper: 'Синтез речи, британский',
};

/** Цвет маркера по типу записи (journal.ts, markOf) — переменными для CSS: токены, а не значения. */
export const markStyle = (k: MarkKind) => ({ '--m': `var(--mark-${k})`, '--m-soft': `var(--mark-${k}-soft)` }) as CSSProperties;

/**
 * Высота окна YouGlish: их плеер от 240 до 454px ширины почти одной высоты, около 200px (замерено в
 * браузере 2026-12-22: 201 при 240–300, 206 при 362, 215 при 454). Окно чуть ниже плеера: снизу
 * срезается полоска видео, а не выглядывает их интерфейс.
 */
const ygHeight = (width: number) => Math.floor(190 + width / 40);

const PLAY = <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2v12l10-6z" /></svg>;
const PAUSE = (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <rect x="3" y="2.5" width="3.6" height="11" rx="1" /><rect x="9.4" y="2.5" width="3.6" height="11" rx="1" />
    </svg>
);

/** Значок плей ↔ пауза: оба на месте, сменяются прозрачностью и масштабом (CSS). */
export function PlayIcon({ playing }: { playing: boolean }) {
    return (
        <span className={`dict-play${playing ? ' dict-play--on' : ''}`} aria-hidden="true">
            <span className="dict-play__a">{PLAY}</span>
            <span className="dict-play__b">{PAUSE}</span>
        </span>
    );
}

function SoundButton({ s }: { s: Sound }) {
    const st = useSound(s.url);
    const name = SOURCE_NAME[s.source];
    return (
        <button type="button" className={`dict-chip dict-sound${st === 'playing' ? ' dict-chip--on' : ''}`}
            aria-label={`${st === 'playing' ? 'Пауза' : 'Послушать'}, ${name}`}
            title={st === 'bad' ? 'Не играет' : SOURCE_TITLE[s.source]} disabled={st === 'bad'}
            onClick={() => toggleSound(s.url)}>
            <PlayIcon playing={st === 'playing'} />
            {name}
        </button>
    );
}

/** Текст с выражением-маркером: место токена — по тем же правилам, что во фразе разбора. */
function Marked({ text, token, query }: { text: string; token: string; query: string }) {
    const at = locate(text, token) ?? locate(text, query);
    if (!at) return <>{text}</>;
    return <>{text.slice(0, at[0])}<mark className="dict-mark">{text.slice(...at)}</mark>{text.slice(at[1])}</>;
}

const SPEEDS = [1, 0.75];

/**
 * YouGlish под кнопками звука: видео, субтитр с маркером, ‹ ›, скорость, «Убрать». Монтируется при
 * первом открытии и остаётся: «Убрать» сворачивает и ставит паузу, повторное открытие — без нового поиска.
 */
function YgFold({ YG, query, open, onClose }: { YG: YGApi; query: string; open: boolean; onClose: () => void }) {
    const frame = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState<number | null>(null);
    useLayoutEffect(() => setHeight(ygHeight(frame.current?.clientWidth ?? 0)), []);
    const yg = useYouglish(YG, frame, { word: query, accent: 'uk' }, { onPlay: onVideoPlay });
    const pause = useRef(yg.pause);
    pause.current = yg.pause;
    useEffect(() => registerVideo(() => pause.current()), []);
    useEffect(() => { if (!open) pause.current(); }, [open]);
    const found = yg.total !== 0;
    const nextSpeed = SPEEDS[(SPEEDS.indexOf(yg.speed) + 1) % SPEEDS.length];

    return (
        <div className={`dict-yg${open ? ' dict-yg--open' : ''}`} aria-hidden={!open} inert={!open}>
            <div className="dict-yg__clip">
                <div className="dict-yg__box">
                    <div ref={frame} className="dict-yg__frame" style={height ? { height } : undefined} />
                    <p className="dict-yg__caption" aria-live="polite">
                        <span><Caption caption={yg.caption} total={yg.total} markClass="dict-mark" /></span>
                    </p>
                    <div className="dict-yg__bar">
                        <button type="button" className="dict-icon" aria-label="Предыдущий пример" title="Предыдущий пример" disabled={!found} onClick={yg.previous}>
                            <Icon name="prev" />
                        </button>
                        <button type="button" className="dict-icon" aria-label="Следующий пример" title="Следующий пример" disabled={!found} onClick={yg.next}>
                            <Icon name="next" />
                        </button>
                        <button type="button" className="dict-icon dict-yg__speed mono" aria-label={`Скорость ${yg.speed}, переключить на ${nextSpeed}`}
                            title="Скорость" onClick={() => yg.pickSpeed(nextSpeed)}>
                            {yg.speed}×
                        </button>
                        <button type="button" className="dict-text-btn dict-yg__close" onClick={onClose}>Убрать</button>
                    </div>
                </div>
            </div>
        </div>
    );
}

/**
 * Карточка: токен, транскрипция и тип, звук и YouGlish, перевод и определение, примеры с маркером.
 * Цвет маркера — по типу (mark). title={false} — без токена (он уже стоит в строке над карточкой);
 * meaning — что встаёт на место перевода (поле правки на вкладке); children — под примерами.
 */
export function CardView({ entry, sounds, mark, title = true, meaning, children }: {
    entry: NewEntry; sounds: Sound[]; mark: MarkKind; title?: boolean; meaning?: ReactNode; children?: ReactNode;
}) {
    const [YG, setYG] = useState<YGApi | null>(null);
    const [yg, setYg] = useState<'off' | 'loading' | 'open' | 'closed' | { error: string }>('off');
    const open = yg === 'open';

    // До нажатия от YouGlish не грузится ничего; повторное открытие — тот же виджет, без нового поиска.
    const toggleYg = () => {
        if (yg === 'open') return setYg('closed');
        if (yg === 'closed') return setYg('open');
        if (yg === 'loading') return;
        setYg('loading');
        loadYouglish().then((api) => { setYG(api); setYg('open'); }, (e) => setYg({ error: e instanceof Error ? e.message : String(e) }));
    };

    return (
        <div className="dict-card" style={markStyle(mark)}>
            {title ? (
                <div className="dict-card__title">
                    <h3 className={`dict-card__token${entry.token.length > 30 ? ' dict-card__token--long' : ''}`}>{entry.token}</h3>
                    <p className="dict-card__meta"><span className="mono">{entry.transcription}</span> {TYPE_RU[entry.type]}</p>
                </div>
            ) : (
                <p className="dict-card__meta"><span className="mono">{entry.transcription}</span></p>
            )}
            <div className="dict-card__sounds">
                {sounds.map((s) => <SoundButton key={s.url} s={s} />)}
                <button type="button" className={`dict-chip${open ? ' dict-chip--on' : ''}`} aria-expanded={open} onClick={toggleYg}
                    title="Примеры произношения в видео">
                    YouGlish
                    {yg === 'loading'
                        ? <span className="spinner dict-chip__spin" aria-hidden="true" />
                        : <svg className="dict-chip__turn" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 6L8 10.5 12.5 6" /></svg>}
                </button>
            </div>
            {typeof yg === 'object' && <p className="error">{yg.error}</p>}
            {YG && <YgFold YG={YG} query={entry.youglishQuery} open={open} onClose={() => setYg('closed')} />}
            <div className="dict-card__meaning">
                {meaning ?? <p className="dict-card__ru">{entry.meaningRu}</p>}
                <p className="dict-card__en">{entry.meaningEn}</p>
            </div>
            <ul className="dict-card__examples">
                {entry.examples.map((x, i) => (
                    <li key={i}>
                        <span className="dict-card__ex-en"><Marked text={x.en} token={entry.token} query={entry.youglishQuery} /></span>
                        <span className="dict-card__ex-ru">{x.ru}</span>
                    </li>
                ))}
            </ul>
            {children}
        </div>
    );
}
