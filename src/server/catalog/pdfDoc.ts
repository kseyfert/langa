import type { Token, Tokens } from 'marked';
import { blockField, inlineField, paragraphEmbed, PHOTO_NAME, type Answers, type Field, type FieldToken } from './article';

// Статья юнита → документ pdfmake (catalog-spec.md, «Экспорт в PDF»; вид — design.md). Переходник по токенам
// разбора статьи (articleTokens): поля, ссылки и встраивания распознаёт тот же код, что у renderArticle, —
// разметка второй раз не разбирается. Без pdfmake и server-only: документ — данные, его проверяют тесты.

/** Узел документа pdfmake: строка, массив или объект с его свойствами. */
export type Content = string | Content[] | { [key: string]: unknown };
export type DocDefinition = { [key: string]: unknown; content: Content[] };

/** A4 в пунктах и поля страницы: ширина текста — для линеек пустых полей. */
const PAGE = { width: 595.28, height: 841.89, margin: 56 };
const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin;
/** Фото — по ширине колонки, но не выше трети страницы (пропорции сохраняются: fit). */
export const PHOTO_MAX_HEIGHT = Math.round((PAGE.height - 2 * PAGE.margin) / 3);

/** Фото полей photo для документа: имя файла → data: URL (читает вызывающий; pdfmake диска не видит). */
export type Photos = Record<string, string>;
/** Что нужно на время сборки: ответы, фото и какие из них попали в документ. */
type Ctx = { answers: Answers; photos: Photos; used: Set<string> };
/** Ответ — цветом: фирменная слива, на белой бумаге читается как чернила другого цвета. */
export const ANSWER_COLOR = '#6b2d5c';
const RULE_COLOR = '#999999';
/** Пустое поле в строке — линейка этой ширины (неразрывные пробелы с подчёркиванием). */
const BLANK = '\u00a0'.repeat(14);
/** Пустое многострочное — столько линеек. */
const AREA_LINES = 4;
/** Пункт с ответом не рвётся между страницами, если короче этого (в знаках): длинный pdfmake не уложит. */
const KEEP_MAX = 1200;

const SAFE_HREF = /^(https?:|mailto:)/i;

/** Сущности HTML в тексте токенов: marked отдаёт исходник, а на экране &amp; — это «&». */
function decode(s: string): string {
    return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e: string) => {
        const k = e.toLowerCase();
        if (k[0] === '#') {
            const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
            return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
        }
        return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' } as Record<string, string>)[k] ?? m;
    });
}

type Style = { bold?: boolean; medium?: boolean; link?: string; strike?: boolean };

/** Стиль текста: *…* — вес 500 (на экране 550: весом, а не курсивом), **…** — 600. */
function styled(text: string, s: Style): Content {
    const o: Record<string, unknown> = { text };
    if (s.bold) o.bold = true;
    else if (s.medium) o.font = 'InterMedium';
    if (s.link) { o.link = s.link; o.decoration = 'underline'; }
    if (s.strike) o.decoration = 'lineThrough';
    return o;
}

const answer = (text: string): Content => ({ text, color: ANSWER_COLOR });

/** Поле в строке: ответ — цветом; пусто — линейка; выбор без ответа — все варианты через « / ». */
function inlineAnswer(f: Field, answers: Answers): Content {
    const v = answers[f.key]?.trim() ? answers[f.key] : '';
    if (v) return answer(v);
    if (f.kind === 'choice') return { text: f.options.join(' / ') };
    return { text: BLANK, decoration: 'underline', decorationColor: RULE_COLOR };
}

function inline(tokens: Token[], answers: Answers, s: Style = {}): Content[] {
    const out: Content[] = [];
    for (const t of tokens) {
        switch (t.type) {
            case 'text': {
                const inner = (t as Tokens.Text).tokens;
                if (inner?.length) out.push(...inline(inner, answers, s));
                else out.push(styled(decode((t as Tokens.Text).text), s));
                break;
            }
            case 'escape': out.push(styled((t as Tokens.Escape).text, s)); break;
            case 'strong': out.push(...inline((t as Tokens.Strong).tokens, answers, { ...s, bold: true })); break;
            case 'em': out.push(...inline((t as Tokens.Em).tokens, answers, { ...s, medium: true })); break;
            case 'del': out.push(...inline((t as Tokens.Del).tokens, answers, { ...s, strike: true })); break;
            case 'codespan': out.push(styled((t as Tokens.Codespan).text, s)); break;
            case 'br': out.push('\n'); break;
            case 'link': {
                const l = t as Tokens.Link;
                out.push(...inline(l.tokens, answers, SAFE_HREF.test(l.href) ? { ...s, link: l.href } : s));
                break;
            }
            case 'image': out.push(styled((t as Tokens.Image).text, s)); break;
            case 'answerField': {
                const f = t as unknown as FieldToken;
                out.push(f.dup ? styled(f.raw, s) : inlineAnswer(inlineField(f), answers));
                break;
            }
            // Сырой HTML на экране показывается текстом — и здесь.
            default: out.push(styled(decode(t.raw), s));
        }
    }
    return out;
}

/** Линейка во всю ширину текста (пустое поле line и input). */
const rule = (top: number): Content => ({
    canvas: [{ type: 'line', x1: 0, y1: 0, x2: TEXT_WIDTH, y2: 0, lineWidth: 0.5, lineColor: RULE_COLOR }],
    margin: [0, top, 0, 0],
});

/**
 * Фото поля photo — по ширине колонки, не выше PHOTO_MAX_HEIGHT; пустое поле не печатается (null). Файла нет —
 * пометка вместо фото: молча пропавший ответ хуже.
 */
function photoBlock(f: Field, ctx: Ctx): Content | null {
    const v = ctx.answers[f.key] ?? '';
    if (!PHOTO_NAME.test(v)) return null;
    if (!ctx.photos[v]) return { text: '[фото не найдено]', color: RULE_COLOR, margin: [0, 2, 0, 6] };
    ctx.used.add(v);
    return { image: v, fit: [TEXT_WIDTH, PHOTO_MAX_HEIGHT], margin: [0, 2, 0, 8] };
}

/** Поле во всю ширину: ответ — цветом, переносы сохраняются; пусто — линейка, у input — несколько. */
function blockAnswer(f: Field, answers: Answers): Content {
    const v = answers[f.key]?.trim() ? answers[f.key] : '';
    if (v) return { text: v, color: ANSWER_COLOR, margin: [0, 2, 0, 4] };
    if (f.kind === 'wide') return { stack: [rule(16)], margin: [0, 0, 0, 6] };
    return { stack: Array.from({ length: AREA_LINES }, () => rule(18)), margin: [0, 0, 0, 6] };
}

/** Видео и звук — подпись и ссылка; YouGlish — список слов: в PDF их не проиграть. */
function embedBlock(e: NonNullable<ReturnType<typeof paragraphEmbed>>): Content {
    if (e.kind === 'youglish') {
        const words = e.items.map((i) => i.label + (i.accent ? ` (${i.accent})` : '')).join(', ');
        return { text: [{ text: 'YouGlish: ', bold: true }, words] };
    }
    const url = e.embed.kind === 'youtube'
        ? `https://www.youtube.com/watch?v=${e.embed.id}${e.embed.start ? `&t=${e.embed.start}` : ''}`
        : e.embed.src;
    const label = e.embed.kind === 'youtube' ? 'Видео' : 'Звук';
    return { text: [{ text: `${label}: `, bold: true }, ...(e.caption ? [`${e.caption} — `] : []), { text: url, link: url, decoration: 'underline' }] };
}

/** Есть ли в токенах поле ответа (пункт списка с ответом не рвётся). */
function withField(tokens: Token[]): boolean {
    return tokens.some((t) => t.type === 'answerField'
        || (t.type === 'code' && !!blockField(t as Tokens.Code))
        || withField([...((t as { tokens?: Token[] }).tokens ?? []), ...((t as Tokens.List).items ?? [])]));
}

const HEADING: Record<number, { fontSize: number; margin: number[] }> = {
    1: { fontSize: 15, margin: [0, 14, 0, 6] },
    2: { fontSize: 13.5, margin: [0, 12, 0, 5] },
    3: { fontSize: 11.5, margin: [0, 9, 0, 4] },
};

/** Поле photo (не повтор ключа) — его токен. */
const photoField = (t: Token | undefined): Field | null => {
    if (t?.type !== 'code' || (t as { dup?: boolean }).dup) return null;
    const f = blockField(t as Tokens.Code);
    return f?.kind === 'photo' ? f : null;
};

/** Короткий абзац перед фото уходит на новую страницу вместе с ним (длиннее — пусть рвётся как обычно). */
const LEAD_MAX = 300;

function blocks(tokens: Token[], ctx: Ctx): Content[] {
    const out: Content[] = [];
    /** Токен, из которого сделан последний блок out. */
    let last: Token | null = null;
    for (let i = 0; i < tokens.length; i++) {
        const c = block(tokens[i], ctx);
        if (c === null) continue;
        if (photoField(tokens[i])) {
            // Фото не отрывается от поля, которое идёт за ним (подпись, ответ по снимку), — одним неразрывным
            // блоком. Короткий абзац перед ним — туда же: иначе он с заголовком оставался внизу страницы, а фото
            // уезжало на следующую.
            const group: Content[] = [c];
            let j = i + 1;
            while (tokens[j]?.type === 'space') j++;
            const next = tokens[j] && withField([tokens[j]]) ? block(tokens[j], ctx) : null;
            if (next !== null) {
                group.push(next);
                i = j;
            }
            if (last?.type === 'paragraph' && last.raw.length <= LEAD_MAX && !withField([last])) group.unshift(out.pop()!);
            out.push(group.length > 1 ? { stack: group, unbreakable: true } : c);
            last = tokens[i];
            continue;
        }
        out.push(c);
        last = tokens[i];
    }
    return out;
}

function block(t: Token, ctx: Ctx): Content | null {
    const { answers } = ctx;
    switch (t.type) {
        case 'space': return null;
        case 'heading': {
            const h = t as Tokens.Heading;
            const look = HEADING[Math.min(h.depth, 3)] ?? HEADING[3];
            // headlineLevel — заголовок не остаётся внизу страницы без текста (pageBreakBefore в pdf.ts).
            return { text: inline(h.tokens, answers), bold: true, fontSize: h.depth > 3 ? 10.5 : look.fontSize, margin: look.margin, headlineLevel: 1 };
        }
        case 'paragraph': {
            const p = t as Tokens.Paragraph;
            const e = paragraphEmbed(p.tokens);
            return e ? { ...(embedBlock(e) as object), margin: [0, 0, 0, 6] } : { text: inline(p.tokens, answers), margin: [0, 0, 0, 6] };
        }
        case 'text': return { text: inline((t as Tokens.Text).tokens ?? [t], answers) };
        case 'list': {
            const l = t as Tokens.List;
            const items = l.items.map((it) => {
                const inner = blocks(it.tokens, ctx);
                const one: Content = inner.length === 1 ? inner[0] : { stack: inner };
                // Пункт с ответом не рвётся между страницами, если помещается целиком.
                return withField(it.tokens) && it.text.length <= KEEP_MAX ? { stack: [one], unbreakable: true } : one;
            });
            const list: Record<string, unknown> = l.ordered ? { ol: items } : { ul: items };
            if (l.ordered && typeof l.start === 'number' && l.start !== 1) list.start = l.start;
            list.margin = [0, 0, 0, 6];
            return list;
        }
        case 'code': {
            const c = t as Tokens.Code & { dup?: boolean };
            const f = blockField(c);
            if (f && !c.dup) return f.kind === 'photo' ? photoBlock(f, ctx) : blockAnswer(f, answers);
            return { text: c.text, preserveLeadingSpaces: true, fontSize: 9.5, margin: [12, 0, 0, 6] };
        }
        case 'table': {
            const tb = t as Tokens.Table;
            const cell = (c: Tokens.TableCell, head: boolean) => ({ text: inline(c.tokens, answers), bold: head || undefined });
            return {
                table: {
                    headerRows: 1,
                    widths: tb.header.map(() => '*'),
                    body: [tb.header.map((c) => cell(c, true)), ...tb.rows.map((r) => r.map((c) => cell(c, false)))],
                },
                layout: 'lightHorizontalLines',
                margin: [0, 0, 0, 8],
            };
        }
        case 'blockquote': {
            const q = t as Tokens.Blockquote;
            // Цитата — линия слева, как на экране.
            return {
                table: { widths: ['*'], body: [[{ stack: blocks(q.tokens, ctx) }]] },
                layout: {
                    hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 1.5 : 0), vLineColor: () => RULE_COLOR,
                    paddingLeft: () => 8, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0,
                },
                margin: [0, 0, 0, 6],
            };
        }
        case 'hr': return { ...(rule(4) as object), margin: [0, 4, 0, 8] };
        case 'html': return { text: decode(t.raw), margin: [0, 0, 0, 6] };
        default: return t.raw?.trim() ? { text: decode(t.raw), margin: [0, 0, 0, 6] } : null;
    }
}

/**
 * Документ: A4, чёрный текст на белом, сверху название юнита, ниже — выбранные части статьи. photos — фото
 * ответов (имя → data: URL); в документ (images) попадают только напечатанные.
 */
export function articleDoc(title: string, tokens: Token[], answers: Answers, photos: Photos = {}): DocDefinition {
    const ctx: Ctx = { answers, photos, used: new Set() };
    const body = blocks(tokens, ctx);
    return {
        pageSize: 'A4',
        pageMargins: [PAGE.margin, PAGE.margin, PAGE.margin, PAGE.margin],
        info: { title },
        defaultStyle: { font: 'Inter', fontSize: 10.5, lineHeight: 1.3, color: '#000000' },
        images: Object.fromEntries([...ctx.used].map((n) => [n, photos[n]])),
        content: [{ text: title, bold: true, fontSize: 18, margin: [0, 0, 0, 12] }, ...body],
    };
}

/**
 * Имя файла — название юнита: кириллица остаётся, знаки, недопустимые в именах файлов (и управляющие),
 * заменяются «_», пробелы схлопываются; пустое — «статья».
 */
export function pdfFileName(title: string): string {
    const base = title
        .replace(/\s+/g, ' ')
        .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_')
        .trim()
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .slice(0, 120)
        .trim();
    return `${base || 'статья'}.pdf`;
}
