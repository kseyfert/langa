// Счётчик под многострочным полем: слова по пробелам без отдельно стоящих тире и знаков, символы с пробелами.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countLabel, countWords } from './wordCount';

test('слова — по пробелам; тире и знаки отдельно словом не считаются', () => {
    assert.equal(countWords(''), 0);
    assert.equal(countWords('   \n '), 0);
    assert.equal(countWords('I think — and you know — it works.'), 7);
    assert.equal(countWords('well - ... ! ? « » 2026'), 2);
    assert.equal(countWords("don't well-known e-mail"), 3);
    assert.equal(countWords('Привет,  мир!\nКак дела?'), 4);
});

test('подпись: два числа; словами — со склонениями; символы с пробелами; пустое — без подписи', () => {
    assert.equal(countLabel(''), null);
    assert.deepEqual(countLabel('one'), { short: '1 · 3', full: '1 слово, 3 символа' });
    assert.deepEqual(countLabel('a b'), { short: '2 · 3', full: '2 слова, 3 символа' });
    assert.equal(countLabel('one two three four five')?.full, '5 слов, 23 символа');
    assert.equal(countLabel(' ')?.full, '0 слов, 1 символ');
    assert.equal(countLabel('x'.repeat(11))?.full, '1 слово, 11 символов');
});
