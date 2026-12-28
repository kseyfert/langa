import { createRequire } from 'node:module';
import path from 'node:path';
import type PdfMake from 'pdfmake';
import type { Content, DocDefinition } from './pdfDoc';

// Сборка PDF статьи (catalog-spec.md, «Экспорт в PDF»): документ из pdfDoc.ts → файл pdfmake на сервере, без
// браузера и внешних программ. Шрифт — статические TTF Inter Tight (@expo-google-fonts): полный набор знаков
// (кириллица, IPA, ‿, стрелки); woff2 из @fontsource порезаны по алфавитам. Сети pdfmake не видит, из файлов —
// только эти шрифты. Без server-only: собирает и скрипт проверки.

/** Корень — литерал от process.cwd(): по нему сборка трассирует файлы (outputFileTracingIncludes в next.config). */
const FONT_DIR = path.join(process.cwd(), 'node_modules', '@expo-google-fonts', 'inter-tight');
const font = (dir: string, file: string) => path.join(FONT_DIR, dir, file);
export const FONT_FILES = {
    regular: font('400Regular', 'InterTight_400Regular.ttf'),
    medium: font('500Medium', 'InterTight_500Medium.ttf'),
    semibold: font('600SemiBold', 'InterTight_600SemiBold.ttf'),
};
const ALLOWED = new Set(Object.values(FONT_FILES));

/**
 * pdfmake и fontkit — при первой сборке и одним require: fontkit — ES-модуль, pdfkit берёт его require-ом, и
 * import здесь же грузил бы его одновременно (ERR_REQUIRE_ESM_RACE_CONDITION при сборке Next).
 */
const load = createRequire(path.join(process.cwd(), 'package.json'));
let pdfmake: typeof PdfMake | null = null;
function setup(): typeof PdfMake {
    if (pdfmake) return pdfmake;
    pdfmake = load('pdfmake') as typeof PdfMake;
    // Inter — основной (400, жирный — 600), InterMedium — *…* весом 500. Курсива в системе нет: его места — те же веса.
    pdfmake.setFonts({
        Inter: { normal: FONT_FILES.regular, bold: FONT_FILES.semibold, italics: FONT_FILES.regular, bolditalics: FONT_FILES.semibold },
        InterMedium: { normal: FONT_FILES.medium, bold: FONT_FILES.semibold, italics: FONT_FILES.medium, bolditalics: FONT_FILES.semibold },
    });
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy((p) => ALLOWED.has(path.resolve(p)));
    return pdfmake;
}

type Face = { hasGlyphForCodePoint(cp: number): boolean };
let faces: Face[] | null = null;
/** Все три начертания: знак, которого нет хоть в одном, в PDF вышел бы пустым квадратом. */
function fontFaces(): Face[] {
    setup();
    // В типах fontkit нет openSync (они — для браузерной сборки), а в node-сборке он есть.
    const { openSync } = load('fontkit') as { openSync(file: string): Face };
    faces ??= Object.values(FONT_FILES).map((f) => openSync(f));
    return faces;
}

/** Знак есть во всех начертаниях шрифта (пробельные и управляющие не проверяются). */
export function inFont(ch: string): boolean {
    const cp = ch.codePointAt(0)!;
    if (/[\s\u0000-\u001f]/.test(ch)) return true;
    return fontFaces().every((f) => f.hasGlyphForCodePoint(cp));
}

/** Эмодзи и их служебные знаки (селектор вида, склейка, оттенок кожи, рамка клавиши). */
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0E\uFE0F\u200D\u20E3]/u;
/** Селекторы вида и склейка: служебные, в шрифте их нет и быть не должно. */
const JOINERS = new Set(['\uFE0E', '\uFE0F', '\u200D', '\u20E3']);

/** Эмодзи, которых нет в шрифте, убираются; стрелки и прочее, что в шрифте есть (→ ↗ ↘), остаются. */
export function stripEmoji(s: string): string {
    const chars = [...s];
    let out = '';
    let cut = false;
    chars.forEach((ch, i) => {
        // С селектором U+FE0F знак просят рисовать эмодзи (❤️) — убирается, даже если в шрифте есть его
        // текстовый вид; без селектора знак из шрифта остаётся (→ ↗ ↘ ❤).
        const keep = !EMOJI.test(ch) || (!JOINERS.has(ch) && chars[i + 1] !== '\uFE0F' && inFont(ch));
        if (keep) out += ch;
        else cut = true;
    });
    // На месте эмодзи между словами остались бы два пробела.
    return cut ? out.replace(/ {2,}/g, ' ') : out;
}

/** Обход строк документа: text и строки внутри массивов. */
export function mapText(c: Content, f: (s: string) => string): Content {
    if (typeof c === 'string') return f(c);
    if (Array.isArray(c)) return c.map((x) => mapText(x, f));
    const o: Record<string, unknown> = { ...c };
    for (const k of ['text', 'stack', 'ul', 'ol']) if (k in o) o[k] = mapText(o[k] as Content, f);
    if (o.table && typeof o.table === 'object') {
        const t = o.table as { body: Content[][] };
        o.table = { ...t, body: t.body.map((row) => row.map((cell) => mapText(cell, f))) };
    }
    return o;
}

type Node = { headlineLevel?: number; startPosition: { verticalRatio: number } };

/** Файл PDF из документа. */
export async function renderPdf(doc: DocDefinition): Promise<Buffer> {
    const make = setup();
    const content = doc.content.map((c) => mapText(c, stripEmoji));
    return make.createPdf({
        ...doc,
        content,
        // Заголовок не остаётся внизу страницы без текста: последний на странице или в нижних 15% — на новую.
        // В pdfmake 0.3 второй аргумент — объект с getFollowingNodesOnPage(), а не массив, как в 0.2.
        pageBreakBefore: (node: Node, page: { getFollowingNodesOnPage(): unknown[] }) =>
            node.headlineLevel === 1 && (node.startPosition.verticalRatio > 0.85 || page.getFollowingNodesOnPage().length === 0),
    }).getBuffer();
}
