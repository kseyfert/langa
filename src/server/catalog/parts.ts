import type { Token, Tokens } from 'marked';
import { blockField, type FieldToken } from './article';

// Части статьи для экспорта в PDF (catalog-spec.md, «Экспорт в PDF»): ## → ###. Строятся из разбора статьи
// (articleTokens) при каждом обращении, нигде не хранятся. Без server-only: их считают и тесты.

/** Часть статьи: свой текст (tokens) и, у ##, части ###. */
export type Part = {
    /** «intro» — текст до первого заголовка; иначе h<номер заголовка в статье>. */
    id: string;
    title: string;
    /** Заголовок части; у вступления — null. */
    heading: Tokens.Heading | null;
    tokens: Token[];
    /** В своём тексте есть поле ответа. */
    hasFields: boolean;
    children: Part[];
};

/** Дерево для выбора в интерфейсе: без токенов. */
export type OutlineNode = { id: string; title: string; hasFields: boolean; children: OutlineNode[] };

/** Текст заголовка без разметки. */
export function plainText(tokens: Token[]): string {
    return tokens.map((t) => {
        const inner = (t as { tokens?: Token[] }).tokens;
        if (inner?.length) return plainText(inner);
        if (t.type === 'answerField') return '';
        return (t as { text?: string }).text ?? '';
    }).join('');
}

function hasFields(tokens: Token[]): boolean {
    for (const t of tokens) {
        if (t.type === 'answerField' && !(t as unknown as FieldToken).dup) return true;
        if (t.type === 'code' && blockField(t as Tokens.Code) && !(t as { dup?: boolean }).dup) return true;
        const inner: Token[] = [
            ...((t as { tokens?: Token[] }).tokens ?? []),
            ...((t as Tokens.List).items ?? []),
            ...((t as Tokens.Table).header ?? []).flatMap((c) => c.tokens),
            ...((t as Tokens.Table).rows ?? []).flat().flatMap((c) => c.tokens),
        ];
        if (inner.length && hasFields(inner)) return true;
    }
    return false;
}

/**
 * Части статьи: текст до первого заголовка — «Вступление» (если в нём что-то есть); # и ## — части верхнего
 * уровня, их текст до первого ### — их собственный; ### — часть внутри последней ## (### до всякого ## — часть
 * верхнего уровня). Заголовки глубже — текст части.
 */
export function articleParts(tokens: Token[]): Part[] {
    const top: Part[] = [];
    let current: Part | null = null;
    let parent: Part | null = null;
    let n = 0;
    const intro: Token[] = [];
    for (const t of tokens) {
        if (t.type === 'heading' && (t as Tokens.Heading).depth <= 3) {
            const h = t as Tokens.Heading;
            const part: Part = { id: `h${n++}`, title: plainText(h.tokens).trim() || '—', heading: h, tokens: [], hasFields: false, children: [] };
            if (h.depth === 3 && parent) parent.children.push(part);
            else {
                top.push(part);
                parent = h.depth <= 2 ? part : null;
            }
            current = part;
            continue;
        }
        (current ? current.tokens : intro).push(t);
    }
    const all = [...top, ...top.flatMap((p) => p.children)];
    for (const p of all) p.hasFields = hasFields(p.tokens);
    if (intro.some((t) => t.type !== 'space')) {
        top.unshift({ id: 'intro', title: 'Вступление', heading: null, tokens: intro, hasFields: hasFields(intro), children: [] });
    }
    return top;
}

export function outlineOf(parts: Part[]): OutlineNode[] {
    return parts.map((p) => ({ id: p.id, title: p.title, hasFields: p.hasFields, children: outlineOf(p.children) }));
}

const flat = (parts: Part[]): Part[] => parts.flatMap((p) => [p, ...flat(p.children)]);

/** Выбор по умолчанию: части с полями ответов; полей нет нигде — вся статья. */
export function defaultSelection(parts: Part[]): string[] {
    const all = flat(parts);
    const withFields = all.filter((p) => p.hasFields);
    return (withFields.length ? withFields : all).map((p) => p.id);
}

/**
 * Что печатать: токены выбранных частей по порядку статьи. Заголовок ## печатается, если выбран его текст или
 * хоть одна его часть ###: без него части ### висели бы без раздела.
 */
export function selectedTokens(parts: Part[], ids: ReadonlySet<string>): Token[] {
    const out: Token[] = [];
    for (const p of parts) {
        const kids = p.children.filter((c) => ids.has(c.id));
        if (!ids.has(p.id) && !kids.length) continue;
        if (p.heading) out.push(p.heading);
        if (ids.has(p.id)) out.push(...p.tokens);
        for (const c of kids) out.push(c.heading!, ...c.tokens);
    }
    return out;
}
