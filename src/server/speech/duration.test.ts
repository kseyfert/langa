import assert from 'node:assert/strict';
import { test } from 'node:test';
import { durationProblem, phonemeCount } from './duration';

test('фонемы считаются без пробелов, ударения и пунктуации', () => {
    assert.equal(phonemeCount('plˈeɪn'), 5);
    assert.equal(phonemeCount('ɹˈaɪt ðə wˈɜːd plˈeɪn hˈiə.'), 18);
});

test('обычная речь проходит', () => {
    assert.equal(durationProblem(0.55, 'plˈeɪn'), undefined);               // слово отдельно
    assert.equal(durationProblem(1.6, 'ɹˈaɪt ðə wˈɜːd plˈeɪn hˈiə'), undefined); // рамка
});

test('шум вместо речи (cori: 4.5 с на «ɹˈat») — ошибка', () => {
    assert.match(durationProblem(4.5, 'ɹˈat') ?? '', /не похож на речь/);
});

test('обрезанный звук — ошибка', () => {
    assert.match(durationProblem(0.1, 'ɹˈaɪt ðə wˈɜːd plˈeɪn hˈiə') ?? '', /не похож на речь/);
});

test('пустые фонемы — ошибка', () => {
    assert.equal(durationProblem(1, 'ˈ '), 'нет фонем');
});
