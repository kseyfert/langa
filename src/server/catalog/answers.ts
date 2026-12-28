import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { articleAnswers, units } from '../db/schema';
import { ANSWER_KEY, PHOTO_NAME, type Answers } from './article';
import { deletePhoto, savePhoto } from './photos';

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

/** Фото по-прежнему нужно, если на него ссылается хоть один ответ (то же фото в другом поле или юните). */
async function dropPhotoIfUnused(name: string | undefined): Promise<void> {
    if (!name || !PHOTO_NAME.test(name)) return;
    const [{ n }] = await db().select({ n: sql<number>`count(*)::int` }).from(articleAnswers).where(eq(articleAnswers.value, name));
    if (!n) deletePhoto(name);
}

async function answerOf(unitId: number, key: string): Promise<string | undefined> {
    const [row] = await db().select({ value: articleAnswers.value }).from(articleAnswers)
        .where(and(eq(articleAnswers.unitId, unitId), eq(articleAnswers.key, key)));
    return row?.value;
}

/**
 * Фото в поле photo (bytes) или «убрать» (null): файл — в data/article-photos/, в ответе — его имя. Старое фото
 * поля удаляется, если на него больше нет ссылок; новое — тоже, если ответ не записался. Возвращает новое имя.
 */
export async function savePhotoAnswer(unitId: number, key: string, bytes: Uint8Array | null): Promise<string> {
    if (!Number.isSafeInteger(unitId) || !ANSWER_KEY.test(key)) throw new Error('Неверное поле');
    const old = await answerOf(unitId, key);
    const name = bytes ? savePhoto(bytes) : '';
    try {
        await saveAnswer(unitId, key, name);
    } catch (e) {
        if (name && name !== old) await dropPhotoIfUnused(name);
        throw e;
    }
    if (old !== name) await dropPhotoIfUnused(old);
    return name;
}
