import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targetOf, verbForms } from './forms';
import { googleError } from './google';

const forms = (src: string, tr = '') => verbForms(src, tr)?.join(', ') ?? null;

test('глаголы: три формы', () => {
    assert.equal(forms('understand'), 'understand, understood, understood');
    assert.equal(forms('go'), 'go, went, gone');
    assert.equal(forms('went'), 'go, went, gone');
    assert.equal(forms('found'), 'find, found, found');
    assert.equal(forms('lay'), 'lay, laid, laid');
    assert.equal(forms('be'), 'be, was / were, been');
    assert.equal(forms('admit'), 'admit, admitted, admitted');
    assert.equal(forms('visit'), 'visit, visited, visited');
    assert.equal(forms('travel'), 'travel, travelled, travelled');
    assert.equal(forms('stop'), 'stop, stopped, stopped');
    assert.equal(forms('play'), 'play, played, played');
    assert.equal(forms('study'), 'study, studied, studied');
    assert.equal(forms('procrastinate'), 'procrastinate, procrastinated, procrastinated');
    assert.equal(forms('to book'), 'book, booked, booked');
    assert.equal(forms('Burn'), 'burn, burnt / burned, burnt / burned');
    assert.equal(forms('left'), 'leave, left, left');
    assert.equal(forms('stopped'), 'stop, stopped, stopped');
});

test('не глаголы и не одно слово — без форм', () => {
    for (const w of ['water', 'house', 'friend', 'hand', 'happy', 'book', 'go home', 'to go home']) assert.equal(forms(w), null, w);
});

test('русский ввод: инфинитив и перевод одним словом', () => {
    assert.equal(forms('забывать', 'forget'), 'forget, forgot, forgotten');
    assert.equal(forms('поливать', 'water'), 'water, watered, watered');
    assert.equal(forms('запаниковать', 'to panic'), 'panic, panicked, panicked');
    assert.equal(forms('мать', 'mother'), null);
    assert.equal(forms('часть', 'part'), null);
    assert.equal(forms('власть', 'power'), null);
    assert.equal(forms('кровать', 'bed'), null);
    assert.equal(forms('забыл', 'forgot'), null);   // не инфинитив
    assert.equal(forms('забывать', 'to forget about'), null);   // перевод не одним словом
});

test('направление: по буквам, чего больше', () => {
    assert.equal(targetOf('привет'), 'en');
    assert.equal(targetOf('hello'), 'ru');
    assert.equal(targetOf('это deadline'), 'ru');            // 3 кириллицы против 8 латиницы
    assert.equal(targetOf('сдать отчёт до deadline'), 'en');
    assert.equal(targetOf('abc где'), 'ru');                 // поровну — на русский
    assert.equal(targetOf('123'), 'ru');
});

test('ошибки Google: понятный текст без тела ответа', () => {
    const e = (status: number, reason: string, message = '') => googleError(status, { error: { code: status, message, errors: [{ reason }] } });
    assert.match(e(403, 'dailyLimitExceeded', 'Daily Limit Exceeded'), /лимит/);
    assert.match(e(403, 'rateLimitExceeded'), /лимит/);
    assert.match(googleError(429, null), /лимит/);
    assert.match(e(400, 'badRequest', 'API key not valid. Please pass a valid API key.'), /Ключ/);
    assert.match(googleError(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }), /Ключ/);
    assert.match(e(403, 'accessNotConfigured', 'Cloud Translation API has not been used in project 123456'), /не включён/);
    assert.match(googleError(403, { error: { details: [{ reason: 'SERVICE_DISABLED' }] } }), /не включён/);
    assert.equal(googleError(500, null), 'Google Translate ответил 500');
    assert.doesNotMatch(e(403, 'accessNotConfigured', 'project 123456'), /123456/);
});
