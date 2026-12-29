import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertText } from './insertText';

test('вставка в пустое поле и в конец', () => {
    assert.deepEqual(insertText('', 0, 0, ' I live here. '), { value: 'I live here.', caret: 12 });
    assert.deepEqual(insertText('Hello', 5, 5, 'world'), { value: 'Hello world', caret: 11 });
    assert.deepEqual(insertText('Hello ', 6, 6, 'world'), { value: 'Hello world', caret: 11 });
});

test('вставка в середину и вместо выделения, набранное остаётся', () => {
    assert.deepEqual(insertText('I here', 1, 1, 'live'), { value: 'I live here', caret: 6 });
    assert.deepEqual(insertText('I live here', 2, 6, 'stay'), { value: 'I stay here', caret: 6 });
    assert.deepEqual(insertText('I live.', 6, 6, 'here'), { value: 'I live here.', caret: 11 });
});

test('пустое распознавание ничего не меняет', () => {
    assert.deepEqual(insertText('abc', 1, 2, '  '), { value: 'abc', caret: 2 });
});
