import { isOpenEvaluation, type ClosedEvaluation, type Evaluation, type ExerciseStatus, type ItemDispute, type Verdict } from './types';

// Статус, вердикт и пересчёт оценки после оспаривания — чистые функции без server-only:
// их проверяют тесты, а applyDispute зовёт и клиент, чтобы обновить оценку на экране.

/**
 * Статус задания по оценке последней попытки — specs/exercise-spec.md §6. Не хранится:
 * завершённое задание новых попыток не принимает, так что последняя попытка его и определяет.
 */
export function statusOf(attempts: readonly { seq: number; evaluation: Evaluation }[]): ExerciseStatus | null {
    const last = attempts.reduce<(typeof attempts)[number] | null>((a, b) => (a && a.seq > b.seq ? a : b), null);
    if (!last) return null;
    const ev = last.evaluation;
    if (!isOpenEvaluation(ev)) return ev.correct === ev.total ? 'accepted' : 'failed';
    return ({ correct_target: 'accepted', incorrect: 'failed', correct_non_target: null } as const)[ev.verdict];
}

/**
 * Вердикт попытки для просмотра и фильтрации. У gap/choice — по пакету целиком;
 * рейтинг для них берёт долю верных из evaluation, а не это поле.
 */
export function verdictOf(evaluation: Evaluation): Verdict {
    if (isOpenEvaluation(evaluation)) return evaluation.verdict;
    return evaluation.correct === evaluation.total ? 'correct_target' : 'incorrect';
}

/** Пустой ответ пункта: пропуск без текста или вариант не выбран — оспаривать нечего. */
const isEmpty = (given: ClosedEvaluation['items'][number]['given']) => given == null || (typeof given === 'string' && !given.trim());

/**
 * Почему пункт нельзя оспорить; null — можно. Номер в тексте — с 1, как на экране. Уже оспоренный —
 * можно: повтор (ответ первого запроса не дошёл, решение записал параллельный) получает сохранённое решение.
 */
export function disputeProblem(ev: ClosedEvaluation, index: number): string | null {
    const item = ev.items.find((i) => i.index === index);
    if (!item) return `В задании нет пункта ${index + 1}`;
    if (item.dispute) return null;
    if (item.correct) return `Пункт ${index + 1} засчитан, оспаривать нечего`;
    if (isEmpty(item.given)) return `В пункте ${index + 1} нет ответа`;
    return null;
}

/** Решение, уже записанное в пункт index; undefined — пункт не оспорен. */
export const savedDispute = (ev: ClosedEvaluation, index: number): ItemDispute | undefined =>
    ev.items.find((i) => i.index === index)?.dispute;

/**
 * Оценка после решения судьи по пункту index (exercise-spec §4.2): решение пишется в пункт,
 * засчитанный становится верным, число верных пересчитывается по пунктам. Остальное — ответ,
 * время попытки — не меняется: рейтинг пересчитается из лога сам. Первое решение по пункту
 * окончательно: если пункт уже оспорен, оценка та же, а dispute — сохранённое решение, не новое.
 * Пункт, который нельзя оспорить, — ошибка.
 */
export function applyDispute(ev: ClosedEvaluation, index: number, dispute: ItemDispute): { evaluation: ClosedEvaluation; dispute: ItemDispute } {
    const problem = disputeProblem(ev, index);
    if (problem) throw new Error(problem);
    const saved = savedDispute(ev, index);
    if (saved) return { evaluation: ev, dispute: saved };
    const items = ev.items.map((i) => (i.index === index ? { ...i, correct: dispute.accepted, dispute } : i));
    return { evaluation: { ...ev, items, correct: items.filter((i) => i.correct).length }, dispute };
}
