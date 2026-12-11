import type { SoundContent } from '../../src/server/exercises/types';
import { closedGenerateSuite, code } from '../closed-generate';

// Evals генерации sound (architecture.md, «Evals»): всё общее — в closed-generate.ts.
// Ключ уже сверен со словарём при нормализации; главное число — valid_items: сколько пунктов
// словарь отбраковал (причины — в отчёте). Судья смотрит то, чего словарь не видит.

type Item = SoundContent['items'][number];

export const suite = closedGenerateSuite<Item>({
    type: 'sound',
    criteria: [
        { key: 'letters_ok', score: 'judge_focus', field: 'letters_ok', pass: (v) => v.letters_ok === true, issue: () => 'выделенные буквы не дают целевой звук' },
        { key: 'not_guessable', score: 'judge_not_guessable', field: 'guessable', pass: (v) => v.guessable === false, issue: () => 'ответ очевиден из подсказки или слово из guide' },
        { key: 'distractors_plausible', score: 'judge_distractors', field: 'distractors_plausible', pass: (v) => v.distractors_plausible === true, issue: () => 'дистрактор — не звук юнита и не типичная ошибка' },
        { key: 'explain_ok', score: 'judge_explain', field: 'explain_ok', pass: (v) => v.explain_ok === true, issue: () => 'explain_ru неверен' },
    ],
    // ipa — из словаря: судья сверяет с ней, а не со своей памятью.
    shown: (it, index, focus) => ({
        index, word: it.word, letters: it.letters, options: it.options, correct: it.correct, answer: it.options[it.correct],
        ipa: it.ipa, explain_ru: it.explain_ru, focus,
    }),
    lines: (it) => [
        `- word: ${code(it.word)} · letters: ${code(it.letters)} · ${it.ipa}`,
        `- options: ${it.options.map((x, k) => (k === it.correct ? `**${code(x)}**` : code(x))).join(' · ')}`,
    ],
});
