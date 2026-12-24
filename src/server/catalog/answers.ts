import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { articleAnswers, units } from '../db/schema';
import { ANSWER_KEY, type Answers } from './article';

export type { Answers };

// Ответы в полях статьи юнита (catalog-spec.md, «Поля ответов»). Не проверяются и никуда не идут.

/** Длиннее ответ не нужен: это домашка, а не книга; предел — чтобы случайная вставка не легла в базу. */
const MAX_VALUE = 20_000;

/** Ответы всех юнитов области одним запросом: id юнита → ответы. */
export async function answersOfWorkspace(workspaceId: number): Promise<Map<number, Answers>> {
    const rows = await db()
        .select({ unitId: articleAnswers.unitId, key: articleAnswers.key, value: articleAnswers.value })
        .from(articleAnswers)
        .innerJoin(units, eq(units.id, articleAnswers.unitId))
        .where(eq(units.workspaceId, workspaceId));
    const out = new Map<number, Answers>();
    for (const r of rows) {
        const a = out.get(r.unitId) ?? {};
        a[r.key] = r.value;
        out.set(r.unitId, a);
    }
    return out;
}

export async function answersOfUnit(unitId: number): Promise<Answers> {
    const rows = await db().select({ key: articleAnswers.key, value: articleAnswers.value }).from(articleAnswers).where(eq(articleAnswers.unitId, unitId));
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Сохранить ответ; пустой — убрать строку: пустое поле и нет ответа — одно и то же. */
export async function saveAnswer(unitId: number, key: string, value: string): Promise<void> {
    if (!Number.isSafeInteger(unitId) || !ANSWER_KEY.test(key)) throw new Error('Неверное поле');
    if (value.length > MAX_VALUE) throw new Error(`Ответ длиннее ${MAX_VALUE} знаков`);
    if (!value.trim()) {
        await db().delete(articleAnswers).where(and(eq(articleAnswers.unitId, unitId), eq(articleAnswers.key, key)));
        return;
    }
    await db().insert(articleAnswers).values({ unitId, key, value })
        .onConflictDoUpdate({ target: [articleAnswers.unitId, articleAnswers.key], set: { value: sql`excluded.value` } });
}
