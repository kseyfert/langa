'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import type { PublicContentByType } from '@/server/exercises/types';
import { CheckActions } from './CheckActions';
import { useClosedCheck } from './useClosedCheck';
import './Exercise.css';
import './ChoiceExercise.css';
import './WordPickExercise.css';

type Props =
    | { type: 'sound'; exerciseId: number; content: PublicContentByType['sound']; onDone?: (ok: boolean) => void }
    | { type: 'stress'; exerciseId: number; content: PublicContentByType['stress']; onDone?: (ok: boolean) => void };

/** Слово с выделенными буквами: последнее вхождение — у звука в конце слова это окончание, иначе вхождение одно. */
function marked(word: string, letters: string): ReactNode {
    const at = word.toLowerCase().lastIndexOf(letters.toLowerCase());
    if (at < 0) return word;
    return <>{word.slice(0, at)}<mark className="wordpick__letters">{word.slice(at, at + letters.length)}</mark>{word.slice(at + letters.length)}</>;
}

/**
 * Произношение по написанию (sound, stress): слово и варианты переключателем, как у choice —
 * цифра выбирает вариант и переводит к следующему слову. После проверки — транскрипция из словаря.
 */
export function WordPickExercise(props: Props) {
    const { type, exerciseId, content, onDone } = props;
    const options = (i: number) => (props.type === 'sound' ? props.content.items[i].options : props.content.items[i].syllables);
    const [picked, setPicked] = useState<(number | null)[]>(() => content.items.map(() => null));
    const { checked, error, busy, submit } = useClosedCheck(exerciseId, type, onDone);
    const formId = useId();
    const form = useRef<HTMLFormElement>(null);

    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        submit(picked);
    };

    const groups = () => form.current?.querySelectorAll<HTMLElement>('.pick__opts') ?? [];
    useEffect(() => groups()[0]?.focus({ preventScroll: true }), []);

    // Как у choice: цифра — выбрать и перейти, Enter — перейти, Cmd/Ctrl+Enter — проверить.
    const onKeyDown = (e: KeyboardEvent<HTMLElement>, i: number) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            return form.current?.requestSubmit();
        }
        if (checked || e.metaKey || e.ctrlKey || e.altKey) return;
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
                                <span className="wordpick__word">
                                    {props.type === 'sound' ? marked(it.word, props.content.items[i].letters) : it.word}
                                    {res?.correct && <span className="exercise__mark" aria-label="Верно"><Icon name="ok" /></span>}
                                </span>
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
                                {sol && (
                                    <p className="exercise__note muted">
                                        <span className="mono">{sol.ipa}</span>
                                        {sol.explain_ru && <> · {sol.explain_ru}</>}
                                    </p>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ol>
            <CheckActions formId={formId} result={result} error={error} busy={busy} />
        </form>
    );
}
