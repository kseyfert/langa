'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { checkExercise, disputeItem } from '@/app/actions';
import { applyDispute } from '@/server/exercises/status';
import type { ClosedEvaluation, ContentByType } from '@/server/exercises/types';

type ClosedType = 'gap' | 'choice' | 'sound' | 'stress' | 'hear' | 'stressear';
type Checked<T extends ClosedType> = { evaluation: ClosedEvaluation; solution: ContentByType[T] };

/** Оспаривание пунктов на экране: какие ждут судью и ошибки вызова по пунктам. */
export type Disputes = {
    busy: ReadonlySet<number>;
    errors: Readonly<Record<number, string>>;
    start(index: number): void;
};

/**
 * Проверка закрытого задания: одна попытка, после неё — оценка и задание с ключами.
 * onDone — задание завершено; ok — все пункты верны. onRegrade — оспоренный пункт засчитан,
 * ok — теперь верны все; onDone второй раз не зовётся (он добавил бы отметку и прокрутил окно).
 * onDispute — нажато «Оспорить»: кнопка сейчас исчезнет, фокус надо куда-то вернуть.
 */
export function useClosedCheck<T extends ClosedType>(
    exerciseId: number, type: T, onDone?: (ok: boolean) => void, onRegrade?: (ok: boolean) => void, onDispute?: () => void,
) {
    const [checked, setChecked] = useState<Checked<T> | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, startBusy] = useTransition();
    const router = useRouter();
    // Оценка на сейчас — для пересчёта по ответам судьи, которые приходят в любом порядке.
    const evaluation = useRef<ClosedEvaluation | null>(null);
    const [disputing, setDisputing] = useState<ReadonlySet<number>>(new Set());
    // Запросы в пути — ref, а не state: двойной клик успевает раньше перерисовки.
    const inFlight = useRef(new Set<number>());
    const [disputeErrors, setDisputeErrors] = useState<Record<number, string>>({});

    const submit = (answer: unknown) => {
        if (checked || busy) return;
        startBusy(async () => {
            setError(null);
            const res = await checkExercise(exerciseId, answer);
            if (!res.ok) return setError(res.error);
            if (res.solution?.type !== type || 'verdict' in res.attempt.evaluation) {
                return setError('Сервер вернул проверку не того вида');
            }
            evaluation.current = res.attempt.evaluation;
            setChecked({ evaluation: res.attempt.evaluation, solution: res.solution.content as ContentByType[T] });
            onDone?.(res.attempt.evaluation.correct === res.attempt.evaluation.total);
            // Попытка изменила рейтинг юнита — перечитать страницу с сервера; состояние формы останется.
            router.refresh();
        });
    };

    // Каждый пункт — свой запрос, остальные пункты тем временем доступны. Ответ кладёт в оценку
    // только свой пункт: ответы параллельных оспариваний могут прийти не по порядку.
    const startDispute = (index: number) => {
        if (!evaluation.current || inFlight.current.has(index)) return;
        inFlight.current.add(index);
        setDisputing((s) => new Set(s).add(index));
        setDisputeErrors(({ [index]: _, ...rest }) => rest);
        onDispute?.();
        void (async () => {
            // Отклонён сам вызов (обрыв сети, перезапуск сервера) — как ошибка судьи: кнопка остаётся.
            // Решение могло успеть записаться — повтор вернёт его же, без нового вызова модели.
            const res = await disputeItem(exerciseId, index)
                .catch(() => ({ ok: false as const, error: 'Нет связи с сервером. Попробуй ещё раз.' }));
            inFlight.current.delete(index);
            setDisputing((s) => {
                const next = new Set(s);
                next.delete(index);
                return next;
            });
            if (!res.ok) return setDisputeErrors((e) => ({ ...e, [index]: res.error }));
            const before = evaluation.current!;
            const { evaluation: ev } = applyDispute(before, index, res.dispute);
            if (ev === before) return;
            evaluation.current = ev;
            setChecked((c) => (c ? { ...c, evaluation: ev } : c));
            if (!res.dispute.accepted) return;
            onRegrade?.(ev.correct === ev.total);
            // Засчитанный пункт поднял рейтинг юнита — как после проверки.
            router.refresh();
        })();
    };

    const disputes: Disputes = { busy: disputing, errors: disputeErrors, start: startDispute };
    return { checked, error, busy, submit, disputes };
}
