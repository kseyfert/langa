'use client';

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { isWikiAudio, type ContentByType, type PublicContentByType } from '@/server/exercises/types';
import { CheckActions } from './CheckActions';
import { useClosedCheck } from './useClosedCheck';
import './Exercise.css';
import './ChoiceExercise.css';
import { focusQuietly } from '@/components/focusQuietly';
import './WordPickExercise.css';

type Pickable = 'sound' | 'stress' | 'hear' | 'stressear';
type Props = { [T in Pickable]: { type: T; exerciseId: number; content: PublicContentByType[T]; onDone?: (ok: boolean) => void } }[Pickable];

/**
 * Звук пунктов заданий на слух: элементы грузятся сразу, чтобы «▶» играл без задержки.
 * Новое «▶» останавливает прежний звук — два слова разом не звучат.
 */
function useSounds(urls: string[]) {
    const cache = useRef(new Map<string, HTMLAudioElement>());
    const playing = useRef<HTMLAudioElement | null>(null);
    useEffect(() => {
        for (const u of urls) {
            if (cache.current.has(u)) continue;
            const a = new Audio(u);
            a.preload = 'auto';
            cache.current.set(u, a);
        }
    }, [urls]);
    useEffect(() => () => playing.current?.pause(), []);
    return (url: string) => {
        let a = cache.current.get(url);
        if (!a) {
            a = new Audio(url);
            cache.current.set(url, a);
        }
        playing.current?.pause();
        a.currentTime = 0;
        playing.current = a;
        void a.play().catch(() => undefined);   // браузер не дал играть без жеста — ученик нажмёт «▶» сам
    };
}

/** Кнопка «▶»: иконочная, как в design.md. */
function PlayButton({ onClick, label }: { onClick: () => void; label: string }) {
    return (
        <button type="button" className="icon-btn wordpick__play" title={label} aria-label={label} onClick={onClick}>
            <Icon name="play" />
        </button>
    );
}

/** Откуда звук пункта — после ответа: голос синтеза или запись Wiktionary со ссылкой, автором и лицензией. */
function Source({ item }: { item: ContentByType['hear']['items'][number] | ContentByType['stressear']['items'][number] }) {
    const a = item.audio;
    if (!isWikiAudio(a)) return <>голос {item.voice_name}</>;
    return (
        <>
            запись <a href={a.page} target="_blank" rel="noreferrer">Wiktionary</a> — {a.author}, {a.license}
            {'both' in item && <> · оба слова — голос {item.voice_name}</>}
        </>
    );
}

/** Слово с выделенными буквами: последнее вхождение — у звука в конце слова это окончание, иначе вхождение одно. */
function marked(word: string, letters: string): ReactNode {
    const at = word.toLowerCase().lastIndexOf(letters.toLowerCase());
    if (at < 0) return word;
    return <>{word.slice(0, at)}<mark className="wordpick__letters">{word.slice(at, at + letters.length)}</mark>{word.slice(at + letters.length)}</>;
}

/**
 * Произношение (sound, stress — по написанию; hear, stressear — на слух): слово и варианты
 * переключателем, как у choice — цифра выбирает вариант и переводит к следующему слову, у заданий
 * на слух пробел проигрывает слово пункта. После проверки — транскрипция из словаря.
 */
export function WordPickExercise(props: Props) {
    const { type, exerciseId, content, onDone } = props;
    const options = (i: number): string[] => {
        switch (props.type) {
            case 'sound': return props.content.items[i].options;
            case 'hear': return props.content.items[i].words;
            default: return props.content.items[i].syllables;
        }
    };
    const urls = useMemo(() => content.items.map((it) => ('audio' in it ? it.audio : '')), [content]);
    const play = useSounds(urls.filter(Boolean));
    const [picked, setPicked] = useState<(number | null)[]>(() => content.items.map(() => null));
    const { checked, error, busy, submit } = useClosedCheck(exerciseId, type, onDone);
    const formId = useId();
    const form = useRef<HTMLFormElement>(null);

    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        submit(picked);
    };

    const groups = () => form.current?.querySelectorAll<HTMLElement>('.pick__opts') ?? [];
    useEffect(() => focusQuietly(groups()[0] ?? null), []);

    // Как у choice: цифра — выбрать и перейти, Enter — перейти, Cmd/Ctrl+Enter — проверить.
    const onKeyDown = (e: KeyboardEvent<HTMLElement>, i: number) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            return form.current?.requestSubmit();
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // Пробел — послушать слово пункта; и после проверки: слушать можно всегда.
        if (e.key === ' ' && urls[i]) {
            e.preventDefault();
            return play(urls[i]);
        }
        if (checked) return;
        const j = Number(e.key) - 1;
        const pick = /^[1-9]$/.test(e.key) && j < options(i).length;
        if (!pick && e.key !== 'Enter') return;
        e.preventDefault();
        if (pick) setPicked((v) => v.map((x, k) => (k === i ? j : x)));
        groups()[i + 1]?.focus();
    };

    const result = checked?.evaluation;
    return (
        <form ref={form} id={formId} className="exercise" onSubmit={onSubmit}>
            {content.instructions_ru && <p className="exercise__instructions">{content.instructions_ru}</p>}
            <ol className="exercise__items">
                {content.items.map((it, i) => {
                    const res = result?.items[i];
                    const sol = checked?.solution.items[i];
                    const p = picked[i];
                    return (
                        <li key={i} className={`exercise__item${res ? (res.correct ? ' exercise__item--ok' : ' exercise__item--bad') : ''}`}>
                            <span className="exercise__num mono">{String(i + 1).padStart(2, '0')}</span>
                            <div>
                                {props.type !== 'hear' && (
                                    <span className="wordpick__word">
                                        {urls[i] && <PlayButton onClick={() => play(urls[i])} label="Слушать — пробел" />}
                                        {props.type === 'sound' ? marked(props.content.items[i].word, props.content.items[i].letters) : props.content.items[i].word}
                                        {res?.correct && <span className="exercise__mark" aria-label="Верно"><Icon name="ok" /></span>}
                                    </span>
                                )}
                                {/* У hear слова до ответа нет: «▶» — в строку с вариантами, пункт в одну строку. */}
                                <div className={props.type === 'hear' ? 'wordpick__line' : undefined}>
                                    {props.type === 'hear' && <PlayButton onClick={() => play(urls[i])} label="Слушать — пробел" />}
                                    <div className="choice pick__opts" role="radiogroup" aria-label={`Слово ${i + 1}`}
                                        tabIndex={0} onKeyDown={(e) => onKeyDown(e, i)}>
                                        {options(i).map((o, j) => {
                                            const mark = sol ? (j === sol.correct ? ' pick__opt--right' : j === p ? ' pick__opt--wrong' : '') : '';
                                            return (
                                                <button key={j} type="button" role="radio" aria-checked={p === j} disabled={!!checked}
                                                    className={`choice__opt${p === j ? ' choice__opt--on' : ''}${mark}`}
                                                    onClick={() => setPicked((v) => v.map((x, k) => (k === i ? j : x)))}>
                                                    <span className="pick__key mono" aria-hidden="true">{j + 1}</span>{o}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    {props.type === 'hear' && res?.correct && <span className="exercise__mark" aria-label="Верно"><Icon name="ok" /></span>}
                                </div>
                                {sol && (
                                    <p className="exercise__note muted">
                                        {'both' in sol ? (
                                            <>
                                                <span className="mono">{sol.words.map((w, k) => `${w} ${sol.ipa[k]}`).join(' · ')}</span>
                                                {' · '}
                                                <button type="button" className="linklike" onClick={() => play(`${urls[i]}/both`)}>▶ оба слова</button>
                                            </>
                                        ) : <span className="mono">{sol.ipa}</span>}
                                        {sol.explain_ru && <> · {sol.explain_ru}</>}
                                    </p>
                                )}
                                {sol && 'voice_name' in sol && <p className="exercise__note muted"><Source item={sol} /></p>}
                            </div>
                        </li>
                    );
                })}
            </ol>
            <CheckActions formId={formId} result={result} error={error} busy={busy} />
        </form>
    );
}
