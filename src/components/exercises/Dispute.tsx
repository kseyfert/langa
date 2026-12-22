'use client';

import type { ClosedEvaluation } from '@/server/exercises/types';
import type { Disputes } from './useClosedCheck';

type Item = ClosedEvaluation['items'][number];

/** Пункт можно оспорить: неверен, ответ не пустой, ещё не оспорен — как disputeProblem на сервере. */
const canDispute = (it: Item) => !it.correct && !it.dispute && it.given != null && !(typeof it.given === 'string' && !it.given.trim());

/**
 * Хвост строки объяснения пункта gap и choice (exercise-spec §8): «Оспорить», пока судья думает —
 * «Проверяю…», после — пометка его решения. lead — перед хвостом уже есть текст, нужен разделитель.
 */
export function DisputeTail({ item, disputes, lead }: { item: Item; disputes: Disputes; lead: boolean }) {
    const sep = lead ? ' · ' : null;
    if (item.dispute) {
        return <>{sep}<span className={`exercise__dispute${item.dispute.accepted ? ' exercise__dispute--ok' : ''}`}>
            {item.dispute.accepted ? 'Засчитано' : 'Вердикт прежний'}
        </span></>;
    }
    if (!canDispute(item)) return null;
    if (disputes.busy.has(item.index)) return <>{sep}<span className="muted">Проверяю…</span></>;
    const error = disputes.errors[item.index];
    return <>
        {sep}
        <button type="button" className="linklike" onClick={() => disputes.start(item.index)}>Оспорить</button>
        {error && <span className="exercise__dispute-error"> {error}</span>}
    </>;
}

/** Есть ли что показать в хвосте: от этого зависит, выводить ли строку объяснения у choice без explain_ru. */
export const hasDisputeTail = (item: Item) => !!item.dispute || canDispute(item);
