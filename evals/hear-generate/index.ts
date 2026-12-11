import type { HearContent } from '../../src/server/exercises/types';
import { closedGenerateSuite, code } from '../closed-generate';

// Evals генерации hear (architecture.md, «Evals»): всё общее — в closed-generate.ts.
// Пара уже сверена со словарём (разница — только звуки юнита), звучащее слово — фонемами phonemizer;
// главное число — valid_items. Судья смотрит то, чего словарь не видит.

type Item = HearContent['items'][number];

export const suite = closedGenerateSuite<Item>({
    type: 'hear',
    criteria: [
        { key: 'pair_ok', score: 'judge_pair', field: 'pair_ok', pass: (v) => v.pair_ok === true, issue: () => 'не настоящая минимальная пара по контрасту юнита' },
        { key: 'not_guessable', score: 'judge_not_guessable', field: 'guessable', pass: (v) => v.guessable === false, issue: () => 'ответ угадывается без слуха или слово из guide' },
        { key: 'explain_ok', score: 'judge_explain', field: 'explain_ok', pass: (v) => v.explain_ok === true, issue: () => 'explain_ru неверен' },
    ],
    // ipa — из словаря: судья сверяет с ней, а не со своей памятью. Какое слово звучит, судье не важно.
    shown: (it, index, focus) => ({ index, words: it.words, ipa: it.ipa, explain_ru: it.explain_ru, focus }),
    // Звучащее слово — жирным.
    lines: (it) => [`- words: ${it.words.map((w, k) => `${k === it.correct ? `**${code(w)}**` : code(w)} ${it.ipa[k]}`).join(' · ')}`],
});
