// Где во вводе стоит кандидат: формы слов, притяжательные, sb / sth, пересечения.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locate, placeAll } from './locate';

const at = (text: string, token: string) => {
    const s = locate(text, token);
    return s && text.slice(...s);
};

test('locate: слово как есть и в другой форме', () => {
    assert.equal(at('my pushy friend has his head screwed on', 'pushy'), 'pushy');
    assert.equal(at('The children are asleep', 'child'), 'children');
    assert.equal(at('She was looking at me', 'look'), 'looking');
    assert.equal(at('He has got over the flu', 'get over'), 'got over');
    assert.equal(at('They stopped talking', 'stop'), 'stopped');
    assert.equal(at('Records were broken', 'record'), 'Records');
    assert.equal(at('record', 'record'), 'record');
});

test('locate: притяжательные и возвратные — любое слово своего вида', () => {
    assert.equal(at('my pushy friend has his head screwed on', 'have your head screwed on'), 'has his head screwed on');
    assert.equal(at('She’s got her head screwed on', 'have your head screwed on'), null);
    assert.equal(at('He made up his mind', 'make up your mind'), 'made up his mind');
    assert.equal(at('She hurt herself', 'hurt yourself'), 'hurt herself');
});

test('locate: sb / sth — несколько слов, на краях не подсвечиваются', () => {
    assert.equal(at('I am looking forward to seeing you', 'look forward to sth'), 'looking forward to');
    assert.equal(at('look forward to', 'look forward to sth'), 'look forward to');
    assert.equal(at('This music gets on my nerves', "get on sb's nerves"), 'gets on my nerves');
    assert.equal(at('It gets on my old neighbour’s nerves', "get on sb's nerves"), 'gets on my old neighbour’s nerves');
    assert.equal(at('She talked him into it', 'talk sb into sth'), 'talked him into');
});

test('locate: другое слово — не найдено, а не «похоже»', () => {
    assert.equal(at('make a photo', 'take a photo'), null);
    assert.equal(at('take a photo', 'take a photo'), 'take a photo');
    assert.equal(at('pushiness', 'pushy'), null);
    assert.equal(at('anything', 'sth'), null);
});

test('placeAll: выражение раньше слов внутри него, пересечения не берутся', () => {
    const text = 'I look forward to the look on his face';
    const p = placeAll(text, [{ key: 'look', token: 'look' }, { key: 'lf', token: 'look forward to sth' }, { key: 'face', token: 'face' }]);
    assert.deepEqual(text.slice(...p.get('lf')!), 'look forward to');
    assert.deepEqual(p.get('look'), [22, 26]);   // второе вхождение: первое занято выражением
    assert.equal(text.slice(...p.get('face')!), 'face');
    assert.equal(placeAll('make a photo', [{ key: 't', token: 'take a photo' }]).size, 0);
});
