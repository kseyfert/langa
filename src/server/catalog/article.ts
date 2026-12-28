import { Marked, type Token, type Tokens, type TokensList } from 'marked';

/**
 * Хосты, с которых ссылка в статье становится встроенным элементом (catalog-spec.md, «Статья юнита»).
 * Всё остальное остаётся ссылкой.
 */
export const EMBED_HOSTS = {
    youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
    audio: ['upload.wikimedia.org'],
    youglish: ['youglish.com', 'www.youglish.com'],
} as const;

const AUDIO_EXT = /\.(mp3|ogg|oga|wav)$/i;
/** Акценты английского в JS API YouGlish. */
const YOUGLISH_ACCENTS = ['us', 'uk', 'aus', 'ca', 'ie', 'sco', 'nz'];

export type Embed =
    | { kind: 'youtube'; id: string; start: number | null }
    | { kind: 'audio'; src: string }
    | { kind: 'youglish'; word: string; accent: string | null };

/** t / start YouTube: «90», «90s», «1m30s», «1h2m3s» → секунды; непонятное — null. */
function seconds(v: string | null): number | null {
    if (!v) return null;
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(v);
    if (!m) return null;
    const s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    return s > 0 ? s : null;
}

/** Что встроить вместо ссылки: null — адрес не из белого списка или не того вида. */
export function embedFor(href: string): Embed | null {
    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if ((EMBED_HOSTS.youtube as readonly string[]).includes(host)) {
        const id = host === 'youtu.be' ? url.pathname.slice(1) : url.pathname === '/watch' ? url.searchParams.get('v') : null;
        if (!id || !/^[\w-]{11}$/.test(id)) return null;
        return { kind: 'youtube', id, start: seconds(url.searchParams.get('t') ?? url.searchParams.get('start')) };
    }
    if ((EMBED_HOSTS.audio as readonly string[]).includes(host)) {
        return AUDIO_EXT.test(url.pathname) ? { kind: 'audio', src: url.href } : null;
    }
    if ((EMBED_HOSTS.youglish as readonly string[]).includes(host)) {
        const m = /^\/pronounce\/([^/]+)\/english(?:\/([a-z]+))?\/?$/.exec(url.pathname);
        if (!m || (m[2] && !YOUGLISH_ACCENTS.includes(m[2]))) return null;
        let word: string;
        try {
            word = decodeURIComponent(m[1]).trim();
        } catch {
            return null;
        }
        return word ? { kind: 'youglish', word, accent: m[2] ?? null } : null;
    }
    return null;
}

/** Пункт виджета YouGlish; label — текст ссылки, у голого URL — слово из адреса. */
export type YouglishItem = { word: string; accent: string | null; label: string };

/**
 * Абзац только из ссылок YouGlish (голые URL или [подпись](URL)) через пробелы, запятые или « · » —
 * список слов одного виджета в порядке ссылок; что-то ещё в абзаце или ссылка мимо белого списка — null.
 */
function youglishList(tokens: Token[]): YouglishItem[] | null {
    const items: YouglishItem[] = [];
    for (const t of tokens) {
        if (t.type === 'text' && /^[\s,·]*$/.test(t.raw)) continue;
        if (t.type !== 'link') return null;
        const link = t as Tokens.Link;
        const e = embedFor(link.href);
        if (e?.kind !== 'youglish') return null;
        items.push({ word: e.word, accent: e.accent, label: link.text && link.text !== link.href ? link.text : e.word });
    }
    return items.length ? items : null;
}

const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Место виджета YouGlish: его ставит Article.tsx, когда место видно; список слов — в data-yg-items. */
function youglishHtml(items: YouglishItem[]): string {
    return `<div class="article__yg" data-yg-items="${escape(JSON.stringify(items))}"><p class="muted">Загружаю…</p></div>\n`;
}

/**
 * caption — текст ссылки; у голого URL он равен адресу, и подписи нет. YouGlish — youglishHtml.
 * У видео адрес в data-src: src ставит Article.tsx, когда видео видно. loading=lazy не спасает — свёрнутые
 * строки высотой 0 стоят рядом, и браузер грузит iframe всех статей страницы разом.
 */
function embedHtml(e: Exclude<Embed, { kind: 'youglish' }>, caption: string | null): string {
    switch (e.kind) {
        case 'youtube': {
            const src = `https://www.youtube-nocookie.com/embed/${e.id}${e.start ? `?start=${e.start}` : ''}`;
            return `<div class="article__video"><iframe data-src="${src}" title="${escape(caption ?? 'YouTube')}" `
                + 'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" '
                + 'referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>\n';
        }
        case 'audio':
            return `<figure class="article__audio"><audio controls preload="none" src="${escape(e.src)}"></audio>`
                + (caption ? `<figcaption>${escape(caption)}</figcaption>` : '') + '</figure>\n';
    }
}

const SAFE_HREF = /^(https?:|mailto:|#|\/)/i;

/** Ответы в полях статьи: ключ поля → текст. */
export type Answers = Record<string, string>;

/** Ключ поля ответа: латиница, цифры, дефис (catalog-spec.md, «Поля ответов»). */
export const ANSWER_KEY = /^[A-Za-z0-9-]+$/;
/** [[ключ]] или [[ключ: a / an / the]] в тексте строки. */
const INLINE_FIELD = /^\[\[([A-Za-z0-9-]+)(?:\s*:\s*([^\]\n]+?))?\s*\]\]/;
/**
 * Язык блока кода поля во всю ширину: «input ключ» — многострочное, «line ключ» — ответ в одну строку,
 * «photo ключ» — одно фото.
 */
const BLOCK_LANG = /^(input|line|photo)\s+([A-Za-z0-9-]+)\s*$/;

/** Ответ поля photo — имя файла в data/article-photos/: sha-256 содержимого и .jpg. */
export const PHOTO_NAME = /^[0-9a-f]{64}\.jpg$/;
/** Адрес фото для браузера (маршрут /api/photos/<имя>). */
export const photoUrl = (name: string) => `/api/photos/${name}`;

/** [[…]] в тексте после разбора. dup — ключ уже был в статье: разметка остаётся текстом. */
export type FieldToken = { type: 'answerField'; raw: string; key: string; options: string[] | null; dup?: boolean };

/** Поле ответа — общее для HTML (renderArticle) и PDF (pdf.ts). */
export type Field =
    | { kind: 'line'; key: string }
    | { kind: 'choice'; key: string; options: string[] }
    | { kind: 'area' | 'wide' | 'photo'; key: string; hint: string };

/** Поле из блока кода «input ключ» / «line ключ» / «photo ключ»; другой блок — null. */
export function blockField(t: Tokens.Code): Field | null {
    const m = BLOCK_LANG.exec(t.lang ?? '');
    if (!m) return null;
    return { kind: m[1] === 'line' ? 'wide' : m[1] === 'photo' ? 'photo' : 'area', key: m[2], hint: t.text.trim() };
}

/** Поле из [[…]]. */
export function inlineField(t: FieldToken): Field {
    return t.options ? { kind: 'choice', key: t.key, options: t.options } : { kind: 'line', key: t.key };
}

/** Абзац — встроенный элемент: список слов YouGlish или видео / звук с подписью; обычный абзац — null. */
export type ParagraphEmbed =
    | { kind: 'youglish'; items: YouglishItem[] }
    | { kind: 'embed'; embed: Exclude<Embed, { kind: 'youglish' }>; caption: string | null };

/**
 * Абзац из ссылок YouGlish — один виджет со списком слов. Иначе ссылка одна в своём абзаце (голый URL или
 * [подпись](URL)) с адресом из EMBED_HOSTS — встроенный элемент; подпись — текст ссылки, у голого URL её нет.
 */
export function paragraphEmbed(tokens: Token[]): ParagraphEmbed | null {
    const items = youglishList(tokens);
    if (items) return { kind: 'youglish', items };
    const solo = tokens.filter((t) => !(t.type === 'text' && !t.raw.trim()));
    if (solo.length !== 1 || solo[0].type !== 'link') return null;
    const link = solo[0] as Tokens.Link;
    const embed = embedFor(link.href);
    if (!embed || embed.kind === 'youglish') return null;
    return { kind: 'embed', embed, caption: link.text && link.text !== link.href ? link.text : null };
}

/** Место поля: само поле ставит Article.tsx (на сервере — пустая рамка того же размера). */
function fieldHtml(f: Field): string {
    const extra: Record<string, string> = f.kind === 'choice' ? { options: JSON.stringify(f.options) }
        : f.kind !== 'line' && f.hint ? { hint: f.hint } : {};
    const data = Object.entries(extra).map(([k, v]) => ` data-${k}="${escape(v)}"`).join('');
    const block = f.kind === 'area' || f.kind === 'wide' || f.kind === 'photo';
    const tag = block ? 'div' : 'span';
    return `<${tag} class="answer answer--${f.kind}" data-answer="${f.key}" data-kind="${f.kind}"${data}></${tag}>${block ? '\n' : ''}`;
}

const marked = new Marked({
    extensions: [{
        name: 'answerField',
        level: 'inline',
        start: (src: string) => src.indexOf('[['),
        tokenizer(src: string): FieldToken | undefined {
            const m = INLINE_FIELD.exec(src);
            if (!m) return undefined;
            const options = m[2] ? m[2].split('/').map((o) => o.trim()).filter(Boolean) : null;
            if (options && options.length < 2) return undefined;
            return { type: 'answerField', raw: m[0], key: m[1], options };
        },
        renderer(t) {
            const f = t as unknown as FieldToken;
            return f.dup ? escape(f.raw) : fieldHtml(inlineField(f));
        },
    }],
    renderer: {
        // Блок кода «input ключ» — многострочное поле, «line ключ» — ответ в одну строку во всю ширину,
        // «photo ключ» — фото; текст блока — подсказка в пустом поле.
        code(t: Tokens.Code & { dup?: boolean }) {
            const f = blockField(t);
            if (!f) return false;
            return t.dup ? `<pre><code>${escape(t.raw)}</code></pre>\n` : fieldHtml(f);
        },
        // Встроенный элемент вместо абзаца (paragraphEmbed): виджет YouGlish, видео или звук.
        paragraph({ tokens }: Tokens.Paragraph) {
            const e = paragraphEmbed(tokens);
            if (!e) return false;
            return e.kind === 'youglish' ? youglishHtml(e.items) : embedHtml(e.embed, e.caption);
        },
        // Сырой HTML в статье не исполняется — показывается текстом.
        html({ text }: Tokens.HTML | Tokens.Tag) {
            return escape(text);
        },
        // javascript: и прочие схемы — только текст ссылки.
        link({ href, tokens }: Tokens.Link) {
            return SAFE_HREF.test(href) ? false : this.parser.parseInline(tokens);
        },
    },
});

/**
 * Разбор статьи — один на HTML (renderArticle) и PDF (pdf.ts): токены marked с полями ответов. Ключ, который
 * в статье уже был, помечается dup — разметка остаётся текстом: два поля с одним ответом путали бы.
 */
export function articleTokens(md: string): TokensList {
    const tokens = marked.lexer(md);
    const seen = new Set<string>();
    marked.walkTokens(tokens, (t) => {
        const key = t.type === 'answerField' ? (t as unknown as FieldToken).key
            : t.type === 'code' ? blockField(t as Tokens.Code)?.key : undefined;
        if (key === undefined) return;
        if (seen.has(key)) (t as { dup?: boolean }).dup = true;
        else seen.add(key);
    });
    return tokens;
}

/** Есть ли в статье поле photo с этим ключом (первое с ключом: повтор — не поле). */
export function hasPhotoField(md: string, key: string): boolean {
    let found = false;
    marked.walkTokens(articleTokens(md), (t) => {
        if (t.type !== 'code' || (t as { dup?: boolean }).dup) return;
        const f = blockField(t as Tokens.Code);
        if (f?.kind === 'photo' && f.key === key) found = true;
    });
    return found;
}

/** Статья юнита (markdown) → HTML для Article.tsx. Чистая функция: рендерится на сервере. */
export function renderArticle(md: string): string {
    return marked.parser(articleTokens(md));
}
