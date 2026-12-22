'use client';

import type { ExerciseView } from '@/server/tasks';
import { ChoiceExercise } from './ChoiceExercise';
import { FreeExercise } from './FreeExercise';
import { GapExercise } from './GapExercise';
import { RephraseExercise } from './RephraseExercise';
import { TranslateExercise } from './TranslateExercise';
import { WordPickExercise } from './WordPickExercise';

type Props = {
    exercise: ExerciseView;
    /** «номер. название» целевого юнита — подпись к правкам в разборе открытого ответа. */
    targetName: string;
    /** Задание завершено; ok — засчитано. */
    onDone?: (ok: boolean) => void;
    /** Оспоренный пункт засчитан (gap, choice); ok — теперь верны все пункты. Отдельно от onDone: тот — один раз на задание. */
    onRegrade?: (ok: boolean) => void;
    /** Нажато «Оспорить» (gap, choice): кнопка исчезает, плеер возвращает фокус на «Дальше». */
    onDispute?: () => void;
};

/** Задание любого типа. Одно место выбора компонента — для строки юнита и для плеера сессии. */
export function AnyExercise({ exercise: ex, targetName, onDone, onRegrade, onDispute }: Props) {
    switch (ex.type) {
        case 'gap': return <GapExercise key={ex.id} exerciseId={ex.id} content={ex.content} onDone={onDone} onRegrade={onRegrade} onDispute={onDispute} />;
        case 'choice': return <ChoiceExercise key={ex.id} exerciseId={ex.id} content={ex.content} onDone={onDone} onRegrade={onRegrade} onDispute={onDispute} />;
        case 'rephrase': return <RephraseExercise key={ex.id} exerciseId={ex.id} content={ex.content} targetName={targetName} onDone={onDone} />;
        case 'translate': return <TranslateExercise key={ex.id} exerciseId={ex.id} content={ex.content} targetName={targetName} onDone={onDone} />;
        case 'free': return <FreeExercise key={ex.id} exerciseId={ex.id} content={ex.content} targetName={targetName} onDone={onDone} />;
        case 'sound': return <WordPickExercise key={ex.id} type="sound" exerciseId={ex.id} content={ex.content} onDone={onDone} />;
        case 'stress': return <WordPickExercise key={ex.id} type="stress" exerciseId={ex.id} content={ex.content} onDone={onDone} />;
        case 'hear': return <WordPickExercise key={ex.id} type="hear" exerciseId={ex.id} content={ex.content} onDone={onDone} />;
        case 'stressear': return <WordPickExercise key={ex.id} type="stressear" exerciseId={ex.id} content={ex.content} onDone={onDone} />;
    }
}
