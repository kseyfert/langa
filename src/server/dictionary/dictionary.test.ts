// Чистая логика словарика: ключ дублей, sb/sth, вариант Britfone у омографов, адрес звука Merriam-Webster.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookup, showIpa } from '../tasks/britfone';
import { mwAudioUrl, pickMerriam } from '../speech/merriam';
import { phraseKey, speakable, tokenKey } from './normalize';
import { distinctVariants, nearestVariant } from './pronounce';

test('tokenKey: регистр, пробелы по краям и внутри, апострофы', () => {
    assert.equal(tokenKey('  Have your  head\tscrewed on '), 'have your head screwed on');
    assert.equal(tokenKey('Look Forward To sth'), 'look forward to sth');
    assert.equal(tokenKey('you’re'), tokenKey("you're"));
    assert.notEqual(tokenKey('record'), tokenKey('records'));
});

test('speakable: sb → somebody, sth → something, только целые слова', () => {
    assert.equal(speakable('look forward to sth'), 'look forward to something');
    assert.equal(speakable('get on sb’s nerves'.replace('’', "'")), "get on somebody's nerves");
    assert.equal(speakable('Sb told sth to sb'), 'Somebody told something to somebody');
    assert.equal(speakable('sthenic sbarro'), 'sthenic sbarro');
});

test('phraseKey: someone / something словаря = sb / sth токена', () => {
    assert.equal(phraseKey('bite someone\'s head off'), phraseKey("bite sb's head off"));
    assert.equal(phraseKey('look forward to something'), phraseKey('look forward to sth'));
});

test('омограф record: вариант по подсказке, ударение решает', () => {
    const variants = distinctVariants(lookup('record')!);
    assert.equal(variants.length, 2);
    assert.equal(showIpa(nearestVariant(variants, '/rɪˈkɔːd/')), '/rɪˈkɔːd/');
    assert.equal(showIpa(nearestVariant(variants, '/ˈrekɔːd/')), '/ˈrekɔːd/');
    // Подсказка в ASCII и без косых — тот же выбор.
    assert.equal(showIpa(nearestVariant(variants, 'rI\'kɔ:d'.replace("'", 'ˈ').replace('I', 'ɪ'))), '/rɪˈkɔːd/');
});

test('mwAudioUrl: подкаталоги bix, gg, number, первая буква', () => {
    const base = 'https://media.merriam-webster.com/audio/prons/en/us/mp3';
    assert.equal(mwAudioUrl('record01'), `${base}/r/record01.mp3`);
    assert.equal(mwAudioUrl('bixgeo01'), `${base}/bix/bixgeo01.mp3`);
    assert.equal(mwAudioUrl('ggamb001'), `${base}/gg/ggamb001.mp3`);
    assert.equal(mwAudioUrl('3d000001'), `${base}/number/3d000001.mp3`);
    assert.equal(mwAudioUrl('_ae00001'), `${base}/number/_ae00001.mp3`);
    assert.equal(mwAudioUrl('Pushy001'), `${base}/p/Pushy001.mp3`);
});

test('pickMerriam: заголовок и часть речи, производное, фраза; иначе null', () => {
    const data = [
        { meta: { id: 'record:1' }, hwi: { hw: 'rec*ord', prs: [{ sound: { audio: 'record03' } }] }, fl: 'noun',
          dros: [{ drp: 'off the record', def: [] }] },
        { meta: { id: 'record:2' }, hwi: { hw: 're*cord', prs: [{ sound: { audio: 'record01' } }] }, fl: 'verb' },
        { meta: { id: 'pushy' }, hwi: { hw: 'pushy', prs: [{ sound: { audio: 'pushy001' } }] }, fl: 'adjective',
          uros: [{ ure: 'push*i*ness', fl: 'noun', prs: [{ sound: { audio: 'pushy003' } }] }] },
        { meta: { id: 'get' }, hwi: { hw: 'get' }, fl: 'verb', dros: [{ drp: 'get over', gram: 'phrasal verb', prs: [{ sound: { audio: 'getove01' } }] }] },
    ];
    assert.deepEqual(pickMerriam(data, 'record', 'verb'), { mw: 'record01' });
    assert.deepEqual(pickMerriam(data, 'record', 'noun'), { mw: 'record03' });
    assert.equal(pickMerriam(data, 'record', 'adjective'), null);
    assert.deepEqual(pickMerriam(data, 'pushiness', 'noun'), { mw: 'pushy003' });
    assert.deepEqual(pickMerriam(data, 'get over', 'phrasal_verb'), { mw: 'getove01' });
    assert.equal(pickMerriam(data, 'get over', 'idiom'), null, 'фраза с gram «phrasal verb» — не идиома');
    assert.equal(pickMerriam(data, 'off the record', 'idiom'), null, 'у фразы нет звука');
    assert.equal(pickMerriam(['recorder', 'recording'], 'recordd', 'noun'), null, 'не нашлось — подсказки строками');
});
