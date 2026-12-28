// Экспорт статьи в PDF: деление на части, выбор по умолчанию, поля в документе, имя файла, эмодзи и шрифт.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { articleTokens } from './article';
import { articleParts, defaultSelection, outlineOf, selectedTokens } from './parts';
import { inFont, renderPdf, stripEmoji } from './pdf';
import { ANSWER_COLOR, articleDoc, pdfFileName, PHOTO_MAX_HEIGHT, type Content } from './pdfDoc';

const parts = (md: string) => articleParts(articleTokens(md));
const tree = (md: string) => outlineOf(parts(md)).map((p) => [p.id, p.title, p.hasFields, p.children.map((c) => [c.id, c.title, c.hasFields])]);

/** Все объекты документа подряд (для поиска узлов по свойствам). */
function nodes(c: Content | Content[]): Record<string, unknown>[] {
    if (typeof c === 'string') return [];
    if (Array.isArray(c)) return c.flatMap(nodes);
    const kids = ['text', 'stack', 'ul', 'ol'].flatMap((k) => (k in c ? nodes(c[k] as Content) : []));
    const table = c.table as { body?: Content[][] } | undefined;
    return [c, ...kids, ...(table?.body ? table.body.flat().flatMap(nodes) : [])];
}
/** Весь текст документа строкой. */
function plain(c: Content | Content[]): string {
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map(plain).join('');
    return ['text', 'stack', 'ul', 'ol'].map((k) => (k in c ? plain(c[k] as Content) : '')).join('')
        + ((c.table as { body?: Content[][] } | undefined)?.body?.flat().map(plain).join(' ') ?? '');
}
const doc = (md: string, answers: Record<string, string> = {}) => articleDoc('T', articleTokens(md), answers).content.slice(1);

test('части: вступление, ## со своим текстом и ###, ### без ##, заголовки глубже — текст', () => {
    const md = 'Привет.\n\n## Words\n\nСвой текст.\n\n### Ex 1\n\nGo [[ex1-1]].\n\n#### Deep\n\nтекст\n\n### Ex 2\n\nx\n\n## Notes\n\n```input notes\n```\n';
    assert.deepEqual(tree(md), [
        ['intro', 'Вступление', false, []],
        ['h0', 'Words', false, [['h1', 'Ex 1', true], ['h2', 'Ex 2', false]]],
        ['h3', 'Notes', true, []],
    ]);
    assert.deepEqual(tree('### Lone\n\ntext\n\n## A\n\n### B\n'), [['h0', 'Lone', false, []], ['h1', 'A', false, [['h2', 'B', false]]]]);
    // Без текста до первого заголовка — вступления нет; заголовок с разметкой — текстом.
    assert.deepEqual(tree('## **Bold** `x` [link](https://a.b)\n'), [['h0', 'Bold x link', false, []]]);
});

test('выбор по умолчанию: части с полями; полей нет — вся статья', () => {
    const md = 'Intro\n\n## A\n\n### A1\n\n[[k1]]\n\n### A2\n\ntext\n\n## B\n\n```line k2\n```\n';
    assert.deepEqual(defaultSelection(parts(md)), ['h1', 'h3']);
    assert.deepEqual(defaultSelection(parts('Intro\n\n## A\n\n### A1\n\ntext\n')), ['intro', 'h0', 'h1']);
});

test('печать выбранного: заголовок ## — и когда выбрана только его часть ###', () => {
    const p = parts('Intro\n\n## A\n\nown A\n\n### A1\n\none\n\n### A2\n\ntwo\n\n## B\n\nown B\n');
    const text = (ids: string[]) => selectedTokens(p, new Set(ids)).map((t) => t.type === 'heading' ? `#${t.text}` : t.type === 'paragraph' ? t.text : '').filter(Boolean);
    assert.deepEqual(text(['h2']), ['#A', '#A2', 'two']);
    assert.deepEqual(text(['h0', 'h3']), ['#A', 'own A', '#B', 'own B']);
    assert.deepEqual(text(['intro']), ['Intro']);
});

test('поля в PDF: ответ цветом с переносами, пустые — линейки, выбор — ответ или все варианты', () => {
    const md = 'Go [[a]] and [[b]].\n\nPick [[c: a / an / the]] or [[d: x / y]].\n\n```line e\n```\n\n```line f\n```\n\n```input g\nhint\n```\n\n```input h\n```\n';
    const content = doc(md, { a: 'went', c: 'an', e: 'One sentence.', g: 'line one\nline two' });
    const all = nodes(content);
    const colored = all.filter((n) => n.color === ANSWER_COLOR).map((n) => n.text);
    assert.deepEqual(colored, ['went', 'an', 'One sentence.', 'line one\nline two']);
    // [[b]] пустой — линейка (подчёркнутые неразрывные пробелы).
    assert.ok(all.some((n) => typeof n.text === 'string' && /^ +$/.test(n.text) && n.decoration === 'underline'));
    // Выбор без ответа — все варианты через « / ».
    assert.match(plain(content), /or x \/ y\./);
    // line f — одна линейка, input h — несколько.
    const rules = (n: Record<string, unknown>) => ((n.stack as Record<string, unknown>[] | undefined) ?? []).filter((x) => 'canvas' in x).length;
    assert.deepEqual(all.filter((n) => rules(n) > 0).map(rules), [1, 4]);
});

test('PDF: списки с номерами, вложенные, таблица, цитата, код, *…* и **…**, встраивания', () => {
    const md = [
        '3. three [[x1]]', '4. four', '   - nested', '',
        '| A | B |', '|---|---|', '| [[x2]] | y |', '',
        '> quote', '', '```', 'code  [[nope]]', '```', '',
        '*em* **bold**', '',
        'https://youtu.be/dQw4w9WgXcQ?t=90', '',
        '[ship](https://upload.wikimedia.org/x/En-uk-ship.ogg)', '',
        'https://youglish.com/pronounce/ship/english/uk https://youglish.com/pronounce/sheep/english/us', '',
    ].join('\n');
    const content = doc(md);
    const all = nodes(content);
    const ol = all.find((n) => 'ol' in n)!;
    assert.equal(ol.start, 3);
    assert.ok(nodes(ol.ol as Content).some((n) => 'ul' in n), 'вложенный список');
    // Пункт с полем — неразрывный.
    assert.equal((ol.ol as Record<string, unknown>[])[0].unbreakable, true);
    assert.ok(all.some((n) => 'table' in n));
    assert.ok(all.some((n) => n.preserveLeadingSpaces && n.text === 'code  [[nope]]'));
    assert.ok(all.some((n) => n.text === 'em' && n.font === 'InterMedium'));
    assert.ok(all.some((n) => n.text === 'bold' && n.bold === true));
    const text = plain(content);
    assert.match(text, /Видео: https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&t=90/);
    assert.match(text, /Звук: ship — https:\/\/upload\.wikimedia\.org\/x\/En-uk-ship\.ogg/);
    assert.match(text, /YouGlish: ship \(uk\), sheep \(us\)/);
});

test('имя файла: кириллица остаётся, недопустимые знаки — «_»', () => {
    assert.equal(pdfFileName('24.12 · Rugby'), '24.12 · Rugby.pdf');
    assert.equal(pdfFileName('Звуки /ʃ/ и /s/: ship?'), 'Звуки _ʃ_ и _s__ ship_.pdf');
    assert.equal(pdfFileName('  a\tb  "c" <d>|e*  '), 'a b _c_ _d__e_.pdf');
    assert.equal(pdfFileName('...'), 'статья.pdf');
});

test('эмодзи убираются, стрелки и IPA остаются; знаки статьи есть в шрифте', async () => {
    assert.equal(stripEmoji('Готово ✅ → ↗ ↘ 👍🏽 ʃɪp‿ɪt ❤️ ok'), 'Готово → ↗ ↘ ʃɪp‿ɪt ok');
    for (const ch of 'Привет ʃɒəʊɜːθðŋʒæʌɪˈˌ‿↗↘→←—«»…·') assert.ok(inFont(ch), ch);
    const pdf = await renderPdf(articleDoc('Тест', articleTokens('## Часть\n\nGo [[a]] 🎉.\n'), { a: 'went' }));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('PDF с фото: по ширине колонки, не выше трети страницы, не отрывается от следующего поля; пустое не печатается', async () => {
    const name = `${'b'.repeat(64)}.jpg`;
    const url = `data:image/jpeg;base64,${fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'photo.jpg')).toString('base64')}`;
    const md = '## Фото\n\n```photo p1\n```\n\n```line p1-note\n```\n\n```photo p2\n```\n\nText.\n\n```photo empty\n```\n\n```photo gone\n```\n';
    const answers = { p1: name, p2: name, 'p1-note': 'Доска', gone: `${'c'.repeat(64)}.jpg` };
    const d = articleDoc('T', articleTokens(md), answers, { [name]: url, unused: 'data:,' });
    const all = nodes(d.content);
    const images = all.filter((n) => 'image' in n);
    assert.equal(images.length, 2);
    for (const im of images) assert.deepEqual(im.fit, [483.28, PHOTO_MAX_HEIGHT]);
    assert.ok(PHOTO_MAX_HEIGHT > 240 && PHOTO_MAX_HEIGHT < 250);
    // Фото и поле за ним — один неразрывный блок; за вторым фото текст — без склейки.
    const kept = all.filter((n) => n.unbreakable && (n.stack as Content[]).some((x) => typeof x === 'object' && 'image' in (x as object)));
    assert.equal(kept.length, 1);
    assert.match(plain(kept[0] as Content), /Доска/);
    // Пустое поле не печатается, пропавший файл — пометкой; в images — только напечатанное.
    assert.match(plain(d.content), /\[фото не найдено\]/);
    assert.deepEqual(Object.keys(d.images as object), [name]);
    const pdf = await renderPdf(d);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    // Без фото images пуст, документ собирается.
    const none = articleDoc('T', articleTokens(md), {});
    assert.deepEqual(none.images, {});
    assert.equal(nodes(none.content).filter((n) => 'image' in n).length, 0);
    assert.equal((await renderPdf(none)).subarray(0, 5).toString(), '%PDF-');
});

test('часть с полем photo — часть с полями', () => {
    assert.deepEqual(defaultSelection(parts('## A\n\ntext\n\n## B\n\n```photo x\n```\n')), ['h1']);
});
