// Вкладка «Словарик»: цвет по типу, день записи, журнал (группировка по дню и вводу, место слова во фразе).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULTS } from '../learner/model';
import { dayLabel, entriesWord, entryDay, journal, markOf } from './journal';
import type { Entry, EntryType } from './types';

let ids = 0;
/** Запись для проверки: только то, что читает журнал. at — местное время сервера. */
const entry = (token: string, sourceText: string, at: Date, type: EntryType = 'noun'): Entry => ({
    id: ++ids, token, sourceText, type, day: entryDay(at), createdAt: at.toISOString(), updatedAt: at.toISOString(),
    meaningEn: '', meaningRu: '', transcription: '', audio: [], youglishQuery: token, examples: [], model: '', promptVersion: '',
});

test('markOf: цвет по типу', () => {
    assert.equal(markOf('adjective'), 'quality');
    assert.equal(markOf('adverb'), 'quality');
    assert.equal(markOf('noun'), 'thing');
    assert.equal(markOf('verb'), 'action');
    assert.equal(markOf('phrasal_verb'), 'action');
    for (const t of ['idiom', 'collocation', 'phrase', 'other'] as const) assert.equal(markOf(t), 'phrase');
});

test('entryDay: ночь до DAY_START_HOUR — ещё вчера', () => {
    const h = DEFAULTS.DAY_START_HOUR;
    assert.equal(entryDay(new Date(2026, 11, 22, h)), '2026-12-22');
    assert.equal(entryDay(new Date(2026, 11, 22, h - 1, 59)), '2026-12-21');
    assert.equal(entryDay(new Date(2026, 0, 1, 0, 30)), '2025-12-31');
});

test('dayLabel: без года в этом году, с годом — в другом', () => {
    assert.equal(dayLabel('2026-12-22', '2026-12-23'), '22 дек');
    assert.equal(dayLabel('2025-05-03', '2026-12-23'), '3 мая 2025');
});

test('journal: дни новые сверху, одинаковый ввод одного дня — один блок', () => {
    const phrase = 'my pushy friend has his head screwed on';
    const a = entry('pushy', phrase, new Date(2026, 11, 22, 10, 0), 'adjective');
    const b = entry('have your head screwed on', phrase, new Date(2026, 11, 22, 10, 1), 'idiom');
    const c = entry('record', 'record', new Date(2026, 11, 22, 12, 0));
    const d = entry('record', 'record', new Date(2026, 11, 22, 12, 0), 'verb');
    // Тот же ввод в другой день — свой блок в своём дне.
    const e = entry('pushy', phrase, new Date(2026, 11, 20, 9, 0), 'adjective');
    // Сохранено в 2 ночи 23-го — это ещё 22-е.
    const f = entry('grumpy', 'grumpy', new Date(2026, 11, 23, DEFAULTS.DAY_START_HOUR - 2), 'adjective');
    const days = journal([a, e, b, d, c, f]);
    assert.deepEqual(days.map((x) => x.day), ['2026-12-22', '2026-12-20']);
    const [today, earlier] = days;
    // Блоки — по самой новой записи: grumpy (2 ночи 23-го), record, затем фраза.
    assert.deepEqual(today.blocks.map((x) => x.source), ['grumpy', 'record', phrase]);
    assert.deepEqual(earlier.blocks.map((x) => x.entries.map((y) => y.id)), [[e.id]]);
    const block = today.blocks[2];
    // Слова — в порядке фразы, с местом в ней.
    assert.deepEqual(block.entries.map((x) => x.token), ['pushy', 'have your head screwed on']);
    assert.equal(block.phrase, true);
    assert.equal(phrase.slice(...block.spans.get(a.id)!), 'pushy');
    assert.equal(phrase.slice(...block.spans.get(b.id)!), 'has his head screwed on');
    // Ввод совпадает с токеном — без фразы; два значения record — один блок.
    const rec = today.blocks[1];
    assert.equal(rec.phrase, false);
    assert.deepEqual(rec.entries.map((x) => x.type).sort(), ['noun', 'verb']);
    assert.equal(today.blocks[0].phrase, false);
});

test('journal: слово не нашлось во фразе — фраза без подсветки, слово после найденных', () => {
    const at = new Date(2026, 11, 22, 10);
    const fix = entry('take a photo', 'could you make a photo of us', at, 'collocation');
    const found = entry('us', 'could you make a photo of us', at, 'other');
    const [day] = journal([fix, found]);
    const [block] = day.blocks;
    assert.equal(block.phrase, true);
    assert.equal(block.spans.has(fix.id), false);
    assert.deepEqual(block.entries.map((x) => x.token), ['us', 'take a photo']);
});

test('entriesWord: склонение', () => {
    assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 111, 304].map(entriesWord),
        ['запись', 'записи', 'записей', 'записей', 'записей', 'запись', 'записи', 'записей', 'записей', 'записи']);
});
