import type { StressearContent } from '../../src/server/exercises/types';
import { closedGenerateSuite, code } from '../closed-generate';

// Evals генерации stressear (architecture.md, «Evals»): всё общее — в closed-generate.ts.
// Ключ и число слогов уже сверены со словарём, ударение звучащего слова — фонемами phonemizer; главное число — valid_items (сколько отбраковано).

type Item = StressearContent['items'][number];

export const suite = closedGenerateSuite<Item>({
    type: 'stressear',
    criteria: [
        { key: 'syllables_ok', score: 'judge_focus', field: 'syllables_ok', pass: (v) => v.syllables_ok === true, issue: () => 'слоги разбиты неразумно' },
        { key: 'not_guessable', score: 'judge_not_guessable', field: 'guessable', pass: (v) => v.guessable === false, issue: () => 'ударение угадывается без правила или слово из guide' },
        { key: 'explain_ok', score: 'judge_explain', field: 'explain_ok', pass: (v) => v.explain_ok === true, issue: () => 'explain_ru неверен' },
    ],
    shown: (it, index, focus) => ({
        index, word: it.word, syllables: it.syllables, correct: it.correct, answer: it.syllables[it.correct],
        ipa: it.ipa, explain_ru: it.explain_ru, focus,
    }),
    // Ударный слог — жирным.
    lines: (it) => [`- word: ${code(it.word)} · ${it.syllables.map((s, k) => (k === it.correct ? `**${s}**` : s)).join('-')} · ${it.ipa}`],
});
