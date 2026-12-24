'use server';

import { refresh } from 'next/cache';
import * as catalog from '@/server/catalog';
import * as answers from '@/server/catalog/answers';
import { articleTokens, renderArticle } from '@/server/catalog/article';
import { articleParts, defaultSelection, outlineOf, type OutlineNode } from '@/server/catalog/parts';
import { workspaceContent } from '@/server/content';
import type { Exercise } from '@/server/exercises/types';
import * as learner from '@/server/learner';
import * as tasks from '@/server/tasks';

// Ошибки возвращаются значением: брошенную из server action Next в проде прячет.
type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

function fail(e: unknown, what: string): { ok: false; error: string } {
    if (e instanceof tasks.TaskError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: `${what}: ${e instanceof Error ? e.message : String(e)}` };
}

/** Задание по юниту: заданного типа или, если тип не задан, случайного из типов юнита. Типа не из них — отказ. */
export async function startExercise(unitId: number, type: string | null = null): Promise<Result<{ exercise: tasks.ExerciseView }>> {
    try {
        const unit = await catalog.getUnit(unitId);
        if (!catalog.hasTasks(unit)) return { ok: false, error: 'По этому юниту заданий нет: guide пуст' };
        const area = (await workspaceContent(unit.workspaceId)).types;
        if (!area.length) return { ok: false, error: 'В этой области заданий пока нет: типы не подключены' };
        const types = catalog.unitTypes(area, unit.types);
        if (!types.length) return { ok: false, error: 'По этому юниту заданий нет: ни одного типа области' };
        if (type && !types.includes(type as (typeof types)[number])) return { ok: false, error: `У этого юнита нет заданий типа ${type}` };
        const chosen = (type as (typeof types)[number] | null) ?? types[Math.floor(Math.random() * types.length)];
        return { ok: true, exercise: await tasks.get(unitId, chosen) };
    } catch (e) {
        return fail(e, 'Не получилось составить задание');
    }
}

/**
 * Следующее задание сессии в рабочей области: юнит и тип выбирает планировщик (specs/planner.md).
 * warmup — разминка: статья юнита (и ответы в её полях), если задание по нему первое за сегодня (по базе, любые
 * сессии; план считает это по тому же логу, что и заготовка prepareNextExercise) и статья не пуста; иначе null.
 */
export async function nextSessionExercise(workspaceId: number): Promise<Result<{ exercise: tasks.ExerciseView; targetName: string; warmup: Warmup | null }>> {
    try {
        const plan = await learner.planNext(workspaceId);
        if (!plan) return { ok: false, error: 'Нет юнитов в работе. Отметь юнит в каталоге — наведи на его номер.' };
        const [unit, exercise] = await Promise.all([catalog.getUnit(plan.unitId), tasks.get(plan.unitId, plan.type)]);
        const warmup = plan.firstToday && unit.article.trim()
            ? { unitId: unit.id, html: renderArticle(unit.article), answers: await answers.answersOfUnit(unit.id) }
            : null;
        return { ok: true, exercise, targetName: `${unit.number ?? '—'}. ${unit.title}`, warmup };
    } catch (e) {
        return fail(e, 'Не получилось составить задание');
    }
}

/** Статья юнита на разминке: HTML (renderArticle) и ответы в её полях. */
export type Warmup = { unitId: number; html: string; answers: answers.Answers };

/**
 * Ответ в поле статьи юнита (catalog-spec.md, «Поля ответов»). Без refresh: страница не перерисовывается,
 * набранное в других полях живёт в Article.
 */
export async function saveArticleAnswer(unitId: number, key: string, value: string): Promise<Result<object>> {
    try {
        await answers.saveAnswer(unitId, key, value);
        return { ok: true };
    } catch (e) {
        return fail(e, 'Не сохранилось');
    }
}

/**
 * Части статьи юнита для экспорта в PDF (catalog-spec.md, «Экспорт в PDF»): дерево ## → ### и выбор по
 * умолчанию — части с полями ответов, полей нет — вся статья. Строится из статьи при каждом вызове.
 */
export async function articleOutline(unitId: number): Promise<Result<{ parts: OutlineNode[]; selected: string[] }>> {
    try {
        const unit = await catalog.getUnit(unitId);
        const parts = articleParts(articleTokens(unit.article));
        return { ok: true, parts: outlineOf(parts), selected: defaultSelection(parts) };
    } catch (e) {
        return fail(e, 'Не получилось прочитать статью');
    }
}

/**
 * Заготовить задание, которое планировщик дал бы следующим. Не ждёт генерации:
 * ответ сразу, заготовка доделывается на сервере и отдастся по «Дальше», если план не изменится.
 */
export async function prepareNextExercise(workspaceId: number): Promise<void> {
    try {
        const plan = await learner.planNext(workspaceId);
        if (plan) tasks.prepare(plan.unitId, plan.type);
    } catch (e) {
        console.error(e);   // заготовка — только ускорение
    }
}

/** Проверить ответ на задание. */
export async function checkExercise(exerciseId: number, answer: unknown): Promise<Result<tasks.CheckResult>> {
    try {
        return { ok: true, ...(await tasks.check(exerciseId, answer)) };
    } catch (e) {
        return fail(e, 'Не получилось проверить ответ');
    }
}

/** Оспорить неверный пункт index проверенного gap или choice: судья засчитывает ответ или оставляет вердикт. */
export async function disputeItem(exerciseId: number, index: number): Promise<Result<tasks.DisputeResult>> {
    try {
        return { ok: true, ...(await tasks.dispute(exerciseId, index)) };
    } catch (e) {
        return fail(e, 'Не получилось оспорить');
    }
}

/** Разбор задания с эталоном — после «верно, но без нужной конструкции». */
export async function revealExercise(exerciseId: number): Promise<Result<{ solution: Exercise }>> {
    try {
        return { ok: true, solution: await tasks.reveal(exerciseId) };
    } catch (e) {
        return fail(e, 'Не получилось показать разбор');
    }
}

/** Отметить юнит взятым в работу или снять отметку. */
export async function setUnitStarted(unitId: number, started: boolean): Promise<Result<object>> {
    try {
        await catalog.setStarted(unitId, started);
        // От отметки зависят карта и рейтинги всех юнитов (побочные свидетельства) — страница
        // перерисовывается в ответе на само действие, без отдельного router.refresh().
        refresh();
        return { ok: true };
    } catch (e) {
        return fail(e, 'Не получилось сохранить отметку');
    }
}

/** Итог сессии: count — все задания сессии, units — только юниты с изменившимися шкалами, по position. */
export async function sessionSummary(exerciseIds: number[]): Promise<Result<{ count: number; units: (learner.SessionUnit & { name: string })[] }>> {
    try {
        const units = await learner.sessionSummary(exerciseIds);
        // getUnits отдаёт юниты по position — в этом порядке и строки итога.
        const order = await catalog.getUnits(units.map((u) => u.unitId));
        const byId = new Map(units.map((u) => [u.unitId, u]));
        return {
            ok: true,
            count: exerciseIds.length,
            units: order.map((c) => ({ ...byId.get(c.id)!, name: `${c.number ?? '—'}. ${c.title}` })),
        };
    } catch (e) {
        return fail(e, 'Не получилось собрать итог');
    }
}
