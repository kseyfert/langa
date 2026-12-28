// Статья юнита: какие абзацы становятся встраиванием, какие остаются ссылкой; сырой HTML — текстом.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { embedFor, hasPhotoField, renderArticle } from './article';

/** Список слов плейсхолдера YouGlish из data-yg-items; null — плейсхолдера нет. */
function ygItems(html: string): unknown {
    const m = /data-yg-items="([^"]*)"/.exec(html);
    if (!m) return null;
    return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
}
const yg = (word: string, accent = 'uk') => `https://youglish.com/pronounce/${word}/english/${accent}`;

test('YouTube: watch, youtu.be, t и start → iframe youtube-nocookie', () => {
    assert.deepEqual(embedFor('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { kind: 'youtube', id: 'dQw4w9WgXcQ', start: null });
    assert.deepEqual(embedFor('https://youtu.be/dQw4w9WgXcQ?t=90'), { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 90 });
    assert.deepEqual(embedFor('https://youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s'), { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 90 });
    assert.deepEqual(embedFor('https://m.youtube.com/watch?v=dQw4w9WgXcQ&start=42'), { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 42 });
    const html = renderArticle('Посмотри:\n\nhttps://youtu.be/dQw4w9WgXcQ?t=90\n');
    assert.match(html, /<iframe data-src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?start=90"/);
    assert.doesNotMatch(html, /<a /);
});

test('YouTube не того вида — ссылка', () => {
    assert.equal(embedFor('https://www.youtube.com/channel/UC123'), null);
    assert.equal(embedFor('https://www.youtube.com/watch?v=short'), null);
});

test('аудио с upload.wikimedia.org → <audio>, подпись — текст ссылки', () => {
    const html = renderArticle('[ship /ʃɪp/](https://upload.wikimedia.org/wikipedia/commons/a/ab/En-uk-ship.ogg)');
    assert.match(html, /<audio controls preload="none" src="https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/a\/ab\/En-uk-ship\.ogg"><\/audio>/);
    assert.match(html, /<figcaption>ship \/ʃɪp\/<\/figcaption>/);
    // Голый URL — без подписи.
    assert.doesNotMatch(renderArticle('https://upload.wikimedia.org/x/En-us-sheep.mp3'), /figcaption/);
    // Не аудио и не тот хост — ссылки.
    assert.equal(embedFor('https://upload.wikimedia.org/x/Ship.jpg'), null);
    assert.equal(embedFor('https://example.com/ship.mp3'), null);
});

test('YouGlish → место виджета со словом и акцентом, без скрипта', () => {
    assert.deepEqual(embedFor('https://youglish.com/pronounce/thought/english/uk'), { kind: 'youglish', word: 'thought', accent: 'uk' });
    assert.deepEqual(embedFor('https://youglish.com/pronounce/good%20luck/english'), { kind: 'youglish', word: 'good luck', accent: null });
    assert.equal(embedFor('https://youglish.com/pronounce/thought/french'), null);
    assert.equal(embedFor('https://youglish.com/pronounce/thought/english/xx'), null);
    const html = renderArticle('https://youglish.com/pronounce/thought/english/uk');
    assert.deepEqual(ygItems(html), [{ word: 'thought', accent: 'uk', label: 'thought' }]);
    assert.match(html, /<div class="article__yg" data-yg-items=/);
    assert.doesNotMatch(html, /<script|widget\.js/);
});

test('YouGlish: абзац из ссылок — один виджет со списком слов в порядке ссылок', () => {
    // Подписанные ссылки через « · »: подпись — текст ссылки.
    const signed = renderArticle(`[made](${yg('made')}) · [mad](${yg('mad')}) · [pain](${yg('pain')}) · [pan](${yg('pan')})`);
    assert.deepEqual(ygItems(signed), ['made', 'mad', 'pain', 'pan'].map((w) => ({ word: w, accent: 'uk', label: w })));
    assert.equal((signed.match(/article__yg/g) ?? []).length, 1);
    // Голые URL через пробел и через запятую: подпись — слово из адреса.
    assert.deepEqual(ygItems(renderArticle(`${yg('ship')} ${yg('sheep')}`)), [
        { word: 'ship', accent: 'uk', label: 'ship' }, { word: 'sheep', accent: 'uk', label: 'sheep' },
    ]);
    assert.deepEqual(ygItems(renderArticle(`${yg('ship')}, ${yg('sheep')}`)), [
        { word: 'ship', accent: 'uk', label: 'ship' }, { word: 'sheep', accent: 'uk', label: 'sheep' },
    ]);
    // Разные акценты — у каждого пункта свой.
    assert.deepEqual(ygItems(renderArticle(`[water UK](${yg('water', 'uk')}) · [water US](${yg('water', 'us')})`)), [
        { word: 'water', accent: 'uk', label: 'water UK' }, { word: 'water', accent: 'us', label: 'water US' },
    ]);
});

test('YouGlish: текст или ссылка мимо белого списка в абзаце — обычные ссылки, не виджет', () => {
    const mixed = renderArticle(`Сравни ${yg('ship')} и ${yg('sheep')}`);
    assert.equal(ygItems(mixed), null);
    assert.match(mixed, /<p>Сравни <a href="https:\/\/youglish\.com\/pronounce\/ship\/english\/uk">/);
    const foreign = renderArticle(`[ship](${yg('ship')}) · [sheep](https://example.com/sheep)`);
    assert.equal(ygItems(foreign), null);
    assert.match(foreign, /<a href="https:\/\/example\.com\/sheep">sheep<\/a>/);
    assert.equal(ygItems(renderArticle(`${yg('ship')} ${yg('sheep', 'xx')}`)), null);
});

test('ссылка не одна в абзаце или не из белого списка — остаётся ссылкой', () => {
    assert.match(renderArticle('Видео: https://youtu.be/dQw4w9WgXcQ'), /<p>Видео: <a href="https:\/\/youtu\.be\/dQw4w9WgXcQ">/);
    assert.match(renderArticle('- https://youtu.be/dQw4w9WgXcQ'), /<li><a href=/);
    assert.match(renderArticle('https://vimeo.com/123'), /<p><a href="https:\/\/vimeo\.com\/123">/);
    assert.match(renderArticle('[Cambridge](https://dictionary.cambridge.org/)'), /<a href="https:\/\/dictionary\.cambridge\.org\/">Cambridge<\/a>/);
});

test('сырой HTML и javascript:-ссылки не исполняются', () => {
    const html = renderArticle('<script>alert(1)</script>\n\nТекст <img src=x onerror=alert(1)> и [клик](javascript:alert(1))');
    assert.doesNotMatch(html, /<script|<img|href="javascript/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /и клик<\/p>/);
});

/** Места полей ответов в HTML: ключ, вид и данные. */
function fields(html: string): { key: string; kind: string; options?: unknown; hint?: string }[] {
    const unq = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    return [...html.matchAll(/<(?:span|div) class="answer answer--\w+" data-answer="([^"]+)" data-kind="(\w+)"((?: data-\w+="[^"]*")*)>/g)].map((m) => {
        const f: { key: string; kind: string; options?: unknown; hint?: string } = { key: m[1], kind: m[2] };
        const opt = / data-options="([^"]*)"/.exec(m[3]);
        const hint = / data-hint="([^"]*)"/.exec(m[3]);
        if (opt) f.options = JSON.parse(unq(opt[1]));
        if (hint) f.hint = unq(hint[1]);
        return f;
    });
}

test('поля ответов: строка, выбор, многострочное с подсказкой и без', () => {
    const html = renderArticle([
        'She is very [[ex1-1]] today.',
        '',
        'I saw [[ex2-1: a / an / the]] owl.',
        '',
        '```input match-summary',
        'Напиши, о чём текст',
        '```',
        '',
        '```input essay',
        '```',
    ].join('\n'));
    assert.deepEqual(fields(html), [
        { key: 'ex1-1', kind: 'line' },
        { key: 'ex2-1', kind: 'choice', options: ['a', 'an', 'the'] },
        { key: 'match-summary', kind: 'area', hint: 'Напиши, о чём текст' },
        { key: 'essay', kind: 'area' },
    ]);
    assert.match(html, /<p>She is very <span class="answer answer--line"[^>]*><\/span> today\.<\/p>/);
    assert.doesNotMatch(html, /<pre>/);
});

test('поле в пункте списка и в ячейке таблицы', () => {
    const html = renderArticle('1. He [[ex1-1]] home.\n2. They [[ex1-2: go / goes]] out.\n\n| A | B |\n|---|---|\n| x [[ex3-1]] | y |\n');
    assert.match(html, /<li>He <span class="answer answer--line" data-answer="ex1-1"/);
    assert.match(html, /<li>They <span class="answer answer--choice" data-answer="ex1-2"/);
    assert.match(html, /<td>x <span class="answer answer--line" data-answer="ex3-1"/);
});

test('[[…]] в коде — текст; ключ повторился или вариант один — тоже текст', () => {
    const html = renderArticle('Код `[[ex1-1]]`.\n\n```\n[[ex1-2]]\n```\n\nОдин [[ex1-3]], опять [[ex1-3]], вариант [[ex1-4: one]], кириллица [[упр1]].');
    assert.deepEqual(fields(html), [{ key: 'ex1-3', kind: 'line' }]);
    assert.match(html, /<code>\[\[ex1-1\]\]<\/code>/);
    assert.match(html, /<pre><code>\[\[ex1-2\]\]\n<\/code><\/pre>/);
    assert.match(html, /опять \[\[ex1-3\]\], вариант \[\[ex1-4: one\]\], кириллица \[\[упр1\]\]/);
    // Ключи — на одну статью: в следующей тот же ключ снова поле.
    assert.deepEqual(fields(renderArticle('[[ex1-3]]')), [{ key: 'ex1-3', kind: 'line' }]);
});

test('«line ключ» — ответ в одну строку во всю ширину; в пункте списка тоже', () => {
    const html = renderArticle([
        '```line main-idea',
        'Одним предложением',
        '```',
        '',
        '1. What did she say?',
        '',
        '   ```line ex4-1',
        '   ```',
        '2. Next',
    ].join('\n'));
    assert.deepEqual(fields(html), [
        { key: 'main-idea', kind: 'wide', hint: 'Одним предложением' },
        { key: 'ex4-1', kind: 'wide' },
    ]);
    assert.match(html, /<li><p>What did she say\?<\/p>\n<div class="answer answer--wide" data-answer="ex4-1"/);
    // Другой язык блока и ключ не того вида — обычный код.
    assert.deepEqual(fields(renderArticle('```lines x\n```\n\n```line ключ\n```')), []);
});

test('«photo ключ» — поле фото с подсказкой; в пункте списка; повтор ключа — текст; поиск поля', () => {
    const md = [
        '```photo board',
        'Сфотографируй доску',
        '```',
        '',
        '1. Сними тетрадь',
        '',
        '   ```photo ex1-1',
        '   ```',
        '2. Next',
        '',
        '```photo board',
        '```',
    ].join('\n');
    const html = renderArticle(md);
    assert.deepEqual(fields(html), [
        { key: 'board', kind: 'photo', hint: 'Сфотографируй доску' },
        { key: 'ex1-1', kind: 'photo' },
    ]);
    assert.match(html, /<div class="answer answer--photo" data-answer="ex1-1" data-kind="photo"><\/div>/);
    assert.match(html, /<pre><code>```photo board/);
    assert.equal(hasPhotoField(md, 'ex1-1'), true);
    assert.equal(hasPhotoField(md, 'nope'), false);
    assert.equal(hasPhotoField('```input notes\n```', 'notes'), false);
});
