// Пересчёт оценки закрытого задания после оспаривания пункта (exercise-spec §4.2).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDispute as apply, disputeProblem, statusOf, verdictOf } from './status';
import type { ClosedEvaluation, ItemDispute } from './types';

/** Оценка gap из пунктов: true — верен, false — неверен (ответ есть), null — пустой ответ. */
const evaluation = (marks: (boolean | null)[]): ClosedEvaluation => {
    const items = marks.map((m, index) => ({ index, given: m === null ? '' : `answer ${index}`, correct: m === true }));
    return { items, correct: items.filter((i) => i.correct).length, total: items.length };
};

const decision = (accepted: boolean): ItemDispute =>
    ({ accepted, explain_ru: accepted ? 'Засчитано.' : 'Вердикт прежний.', model: 'm', prompt_version: 'gap-dispute-v1', at: '2026-12-22T10:00:00.000Z' });

const status = (ev: ClosedEvaluation) => statusOf([{ seq: 1, evaluation: ev }]);

/** Только оценка — большинству тестов решение в ответе не нужно. */
const applyDispute = (ev: ClosedEvaluation, index: number, d: ItemDispute) => apply(ev, index, d).evaluation;

test('засчитан: пункт верен, верных на один больше, решение записано', () => {
    const ev = applyDispute(evaluation([true, false, true, false]), 1, decision(true));
    assert.equal(ev.items[1].correct, true);
    assert.equal(ev.items[1].dispute?.accepted, true);
    assert.equal(ev.correct, 3);
    assert.equal(ev.total, 4);
    assert.equal(status(ev), 'failed');
    assert.equal(verdictOf(ev), 'incorrect');
});

test('подтверждён: пункт и счёт прежние, решение записано', () => {
    const before = evaluation([true, false, true]);
    const ev = applyDispute(before, 1, decision(false));
    assert.equal(ev.items[1].correct, false);
    assert.equal(ev.items[1].dispute?.explain_ru, 'Вердикт прежний.');
    assert.equal(ev.correct, 2);
    assert.equal(before.items[1].dispute, undefined, 'исходная оценка не меняется');
});

test('два пункта подряд: второе решение не затирает первое', () => {
    const first = applyDispute(evaluation([false, true, false, true]), 0, decision(true));
    const ev = applyDispute(first, 2, decision(false));
    assert.equal(ev.items[0].dispute?.accepted, true);
    assert.equal(ev.items[0].correct, true);
    assert.equal(ev.items[2].dispute?.accepted, false);
    assert.equal(ev.correct, 3);
});

test('последний неверный пункт засчитан: failed → accepted, вердикт correct_target', () => {
    const before = evaluation([true, true, false, true, true, true]);
    assert.equal(status(before), 'failed');
    const ev = applyDispute(before, 2, decision(true));
    assert.equal(ev.correct, ev.total);
    assert.equal(status(ev), 'accepted');
    assert.equal(verdictOf(ev), 'correct_target');
});

test('нельзя оспорить: верный пункт, пустой ответ, нет пункта', () => {
    const ev = evaluation([true, false, null, false]);
    assert.match(disputeProblem(ev, 0)!, /засчитан/);
    assert.match(disputeProblem(ev, 2)!, /нет ответа/);
    assert.match(disputeProblem(ev, 9)!, /нет пункта/);
    assert.equal(disputeProblem(ev, 3), null);
    assert.throws(() => applyDispute(ev, 0, decision(true)), /засчитан/);
});

test('повтор по оспоренному пункту: прежнее решение, счёт и оценка не меняются', () => {
    for (const first of [true, false]) {
        const ev = applyDispute(evaluation([true, false, false]), 1, decision(first));
        // Засчитанный пункт уже верен, но повтор по нему — не «оспаривать нечего», а сохранённое решение.
        assert.equal(disputeProblem(ev, 1), null);
        const again = apply(ev, 1, decision(!first));
        assert.equal(again.evaluation, ev, 'оценка та же самая');
        assert.equal(again.dispute.accepted, first);
        assert.equal(again.dispute.explain_ru, ev.items[1].dispute!.explain_ru);
        assert.equal(again.evaluation.correct, first ? 2 : 1);
    }
});

test('choice: невыбранный вариант (null) не оспаривается', () => {
    const ev: ClosedEvaluation = { items: [{ index: 0, given: null, correct: false }, { index: 1, given: 0, correct: false }], correct: 0, total: 2 };
    assert.match(disputeProblem(ev, 0)!, /нет ответа/);
    assert.equal(disputeProblem(ev, 1), null);
});
