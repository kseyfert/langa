import type { AnswerByType, ContentByType, Evaluation, ExerciseType, ItemAudio, PublicContentByType } from '../exercises/types';
import type { JsonSchema } from './claude';
import type { Values } from './prompt';

/** Объём свободного ответа в символах. Здесь, а не в free/: рамки показывает и клиент. */
export const FREE_LENGTH = { min: 150, max: 300 } as const;

export type Generated<T extends ExerciseType> = {
    content: ContentByType[T];
    topic: string;
    model: string;
    promptVersion: string;
};

export type Checked = {
    evaluation: Evaluation;
    model: string | null;          // null — проверено локально
    promptVersion: string | null;
};

/** Проверка по ключу (gap, choice, sound…): верен ли каждый пункт. ClosedEvaluation собирает общий код — grade.ts. */
export type KeyCheck<T extends ExerciseType> = {
    by: 'key';
    score(content: ContentByType[T], answer: AnswerByType[T]): boolean[];
    /**
     * Оспаривание неверного пункта (gap, choice; exercise-spec §4.2): значения описания пункта для
     * dispute.md типа — текст, ключ, ответ ученика; explain_ru генератора не передаётся. Нет поля —
     * тип оспорить нельзя (ключ сверен словарём или код не умеет описать пункт), сервер отклоняет запрос.
     */
    dispute?(content: ContentByType[T], index: number, answer: AnswerByType[T]): Values;
};

/**
 * Проверка моделью (открытые типы): тип отдаёт только описание задания для своего grade-user.md,
 * с эталоном. Вызов, схема ответа и нормализация — общие, grade.ts.
 */
export type ModelCheck<T extends ExerciseType> = {
    by: 'model';
    task(content: ContentByType[T]): Values;
};

/**
 * Определение типа заданий — specs/exercise-types.md. Всё, чем типы различаются; общая
 * механика (конвейер генерации, проверка, база) — в tasks/*.ts и про конкретные типы не знает.
 */
export interface TaskType<T extends ExerciseType> {
    type: T;
    /** Пунктов в плане фокуса: по пункту «Употребления» на предложение задания. */
    items: number;
    /** Схема ответа модели при генерации (structured outputs). */
    outputSchema: JsonSchema;
    /** Значения generate.md, нужные только этому типу; общие (юнит, тема, seed, фокус, недавние) подставляет конвейер. */
    generateValues?: Values;
    /**
     * Ответ генерации → содержимое задания; plan — план фокуса, он же content.focus; guide — юнита
     * (sound берёт из него позицию звука, hear — звуки юнита); area — key области (голоса hear и
     * stressear — из её voices.yaml). Ошибка — если задания из ответа не собрать.
     */
    normalize(raw: unknown, plan: string[], guide: string, area: string): ContentByType[T] | Promise<ContentByType[T]>;
    /** Что уходит клиенту до проверки: без ключей, эталонов и объяснений. id — задания (адреса звука). */
    publicContent(content: ContentByType[T], id: number): PublicContentByType[T];
    /**
     * Описания звука задания по пунктам (hear, stressear): конвейер делает звук при генерации, чтобы
     * к показу он был в кэше; пункт, чей синтез не прошёл проверку длительности, отбрасывается.
     */
    audio?(content: ContentByType[T]): ItemAudio[][];
    /** Готовые предложения задания — генератору как «уже было» (variety.ts). */
    sentences(content: ContentByType[T]): string[];
    /** Разобрать ответ, пришедший от клиента; ошибка — если он не той формы. */
    parseAnswer(raw: unknown, content: ContentByType[T]): AnswerByType[T];
    /** Каждая попытка проверяется независимо, без предыдущих. */
    check: KeyCheck<T> | ModelCheck<T>;
}

/** Ошибка, которую можно показать пользователю как есть. */
export class TaskError extends Error {}
