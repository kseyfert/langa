import 'server-only';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { exerciseAttempts, exercises } from '../db/schema';
import { typeOf } from '../tasks/registry';
import { applyDispute, statusOf, verdictOf } from './status';
import {
    isOpenEvaluation,
    type Answer, type Attempt, type ContentByType, type Evaluation, type Exercise,
    type ExerciseType, type ExerciseWithAttempts, type ItemDispute, type PublicContentByType,
} from './types';

export * from './types';
export { disputeProblem, savedDispute, statusOf } from './status';

type ExerciseRow = typeof exercises.$inferSelect;
type AttemptRow = typeof exerciseAttempts.$inferSelect;

function toExercise(r: ExerciseRow): Exercise {
    // Пару type ↔ content гарантирует валидация при записи, а не база.
    return { ...r, createdAt: r.createdAt.toISOString() } as Exercise;
}

function toAttempt(r: AttemptRow): Attempt {
    return { ...r, createdAt: r.createdAt.toISOString() };
}

export async function createExercise<T extends ExerciseType>(input: {
    unitId: number;
    type: T;
    content: ContentByType[T];
    topic: string;
    model: string;
    promptVersion: string;
}): Promise<Exercise> {
    const [row] = await db().insert(exercises).values(input).returning();
    return toExercise(row);
}

export async function getExercise(id: number): Promise<ExerciseWithAttempts> {
    const [row] = await db().select().from(exercises).where(eq(exercises.id, id));
    if (!row) throw new Error(`Задание ${id} не найдено`);
    const attempts = await db()
        .select()
        .from(exerciseAttempts)
        .where(eq(exerciseAttempts.exerciseId, id))
        .orderBy(asc(exerciseAttempts.seq));
    return { ...toExercise(row), attempts: attempts.map(toAttempt) };
}

export async function listExercises({ unitId, limit = 50 }: { unitId?: number; limit?: number } = {}): Promise<Exercise[]> {
    const rows = await db()
        .select()
        .from(exercises)
        .where(unitId != null ? eq(exercises.unitId, unitId) : undefined)
        .orderBy(desc(exercises.createdAt))
        .limit(limit);
    return rows.map(toExercise);
}

/** Содержимое для клиента до проверки: без ключей ответов, эталонов и объяснений — что именно, решает тип. */
export function publicContent(ex: Exercise): PublicContentByType[ExerciseType] {
    return typeOf(ex.type).publicContent(ex.content, ex.id);
}

/**
 * Записывает попытку — в транзакции, со строкой задания под блокировкой,
 * чтобы две попытки не взяли один seq и не прошли мимо завершения.
 */
export async function addAttempt(
    exerciseId: number,
    input: { answer: Answer; evaluation: Evaluation; model: string | null; promptVersion: string | null },
): Promise<Attempt> {
    return db().transaction(async (tx) => {
        const [ex] = await tx.select().from(exercises).where(eq(exercises.id, exerciseId)).for('update');
        if (!ex) throw new Error(`Задание ${exerciseId} не найдено`);
        if ((typeOf(ex.type).check.by === 'model') !== isOpenEvaluation(input.evaluation)) {
            throw new Error(`Оценка не подходит к типу задания ${ex.type}`);
        }

        const last = await tx
            .select({ seq: exerciseAttempts.seq, evaluation: exerciseAttempts.evaluation })
            .from(exerciseAttempts)
            .where(eq(exerciseAttempts.exerciseId, exerciseId))
            .orderBy(desc(exerciseAttempts.seq))
            .limit(1);
        // Отдельной проверки «у gap/choice одна попытка» не нужно: их оценка
        // всегда даёт статус, а в завершённое задание попытка не пишется.
        if (statusOf(last)) throw new Error(`Задание ${exerciseId} уже завершено`);
        const seq = (last[0]?.seq ?? 0) + 1;

        const [row] = await tx
            .insert(exerciseAttempts)
            .values({
                exerciseId,
                seq,
                ...input,
                verdict: verdictOf(input.evaluation),
            })
            .returning();
        return toAttempt(row);
    });
}

/**
 * Записывает решение судьи по пункту закрытого задания (exercise-spec §4.2). Вызов модели — до,
 * вне транзакции; здесь строка попытки под блокировкой и пересчёт от свежей оценки: параллельные
 * оспаривания разных пунктов не затирают друг друга. Пункт уже оспорен параллельным запросом —
 * ничего не пишется, отдаётся сохранённое решение. created_at и answer не меняются — рейтинг
 * пересчитается из лога сам.
 */
export async function saveDispute(attemptId: number, index: number, dispute: ItemDispute): Promise<{ attempt: Attempt; dispute: ItemDispute }> {
    return db().transaction(async (tx) => {
        const [row] = await tx.select().from(exerciseAttempts).where(eq(exerciseAttempts.id, attemptId)).for('update');
        if (!row) throw new Error(`Попытка ${attemptId} не найдена`);
        if (isOpenEvaluation(row.evaluation)) throw new Error(`Попытка ${attemptId} — открытого задания, оспаривается только закрытое`);
        const { evaluation, dispute: decided } = applyDispute(row.evaluation, index, dispute);
        if (evaluation === row.evaluation) return { attempt: toAttempt(row), dispute: decided };
        const [updated] = await tx
            .update(exerciseAttempts)
            .set({ evaluation, verdict: verdictOf(evaluation) })
            .where(eq(exerciseAttempts.id, attemptId))
            .returning();
        return { attempt: toAttempt(updated), dispute: decided };
    });
}
