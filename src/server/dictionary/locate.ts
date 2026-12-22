// Где во вводе стоит кандидат разбора (specs/dictionary-spec.md, «Разбор ввода»): модель отдаёт токен в
// стандартной форме (have your head screwed on), а во вводе — живая форма (has his head screwed on).
// Сопоставление — в коде, без модели и без правки промпта: формы слова, притяжательные и sb / sth.
// Без server-only: им пользуется виджет (подсветка во фразе и в примерах) и тесты.

type Word = { w: string; start: number; end: number };

/** Слова текста с позициями: буквы и цифры, апостроф и дефис внутри слова (she's, well-known). */
export function wordsOf(text: string): Word[] {
    return [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*(?:-[\p{L}\p{N}]+)*/gu)].map((m) => ({
        w: m[0].toLowerCase().replace(/’/g, "'"),
        start: m.index!,
        end: m.index! + m[0].length,
    }));
}

const POSSESSIVE = new Set(['my', 'your', 'his', 'her', 'its', 'our', 'their', "one's"]);
const REFLEXIVE = new Set(['myself', 'yourself', 'himself', 'herself', 'itself', 'ourselves', 'yourselves', 'themselves', 'oneself']);
const isPossessive = (w: string) => POSSESSIVE.has(w) || /'s$|s'$/.test(w);

/**
 * Неправильные формы: глаголы (основа → прошедшее, причастие и формы на -s, где они не по правилу) и
 * существительные. Только то, что встречается в выражениях; остальное — по правилам в formsOf.
 */
const IRREGULAR: Record<string, string[]> = {
    be: ['am', 'is', 'are', 'was', 'were', 'been', 'being', "'s", "'re", "'m"],
    have: ['has', 'had', 'having', "'ve", "'d"],
    do: ['does', 'did', 'done', 'doing'],
    go: ['goes', 'went', 'gone'],
    get: ['got', 'gotten', 'getting'],
    take: ['took', 'taken'],
    make: ['made'],
    give: ['gave', 'given'],
    come: ['came'],
    see: ['saw', 'seen'],
    know: ['knew', 'known'],
    think: ['thought'],
    say: ['said', 'says'],
    tell: ['told'],
    find: ['found'],
    keep: ['kept'],
    leave: ['left'],
    feel: ['felt'],
    bring: ['brought'],
    buy: ['bought'],
    catch: ['caught'],
    teach: ['taught'],
    fight: ['fought'],
    seek: ['sought'],
    run: ['ran', 'running'],
    begin: ['began', 'begun', 'beginning'],
    break: ['broke', 'broken'],
    fall: ['fell', 'fallen'],
    hold: ['held'],
    stand: ['stood'],
    understand: ['understood'],
    pay: ['paid'],
    lay: ['laid'],
    lie: ['lay', 'lain', 'lying'],
    lose: ['lost'],
    speak: ['spoke', 'spoken'],
    write: ['wrote', 'written'],
    ride: ['rode', 'ridden'],
    drive: ['drove', 'driven'],
    rise: ['rose', 'risen'],
    eat: ['ate', 'eaten'],
    drink: ['drank', 'drunk'],
    sing: ['sang', 'sung'],
    ring: ['rang', 'rung'],
    swim: ['swam', 'swum'],
    throw: ['threw', 'thrown'],
    blow: ['blew', 'blown'],
    grow: ['grew', 'grown'],
    draw: ['drew', 'drawn'],
    fly: ['flew', 'flown', 'flies'],
    wear: ['wore', 'worn'],
    tear: ['tore', 'torn'],
    bear: ['bore', 'borne', 'born'],
    swear: ['swore', 'sworn'],
    choose: ['chose', 'chosen'],
    freeze: ['froze', 'frozen'],
    steal: ['stole', 'stolen'],
    wake: ['woke', 'woken'],
    forget: ['forgot', 'forgotten', 'forgetting'],
    forgive: ['forgave', 'forgiven'],
    hide: ['hid', 'hidden'],
    bite: ['bit', 'bitten'],
    shake: ['shook', 'shaken'],
    sleep: ['slept'],
    sweep: ['swept'],
    weep: ['wept'],
    meet: ['met'],
    feed: ['fed'],
    lead: ['led'],
    read: ['read'],
    send: ['sent'],
    spend: ['spent'],
    lend: ['lent'],
    bend: ['bent'],
    build: ['built'],
    sell: ['sold'],
    hear: ['heard'],
    mean: ['meant'],
    deal: ['dealt'],
    win: ['won', 'winning'],
    sit: ['sat', 'sitting'],
    hang: ['hung'],
    stick: ['stuck'],
    strike: ['struck'],
    dig: ['dug', 'digging'],
    shine: ['shone'],
    shoot: ['shot'],
    slide: ['slid'],
    light: ['lit'],
    spin: ['spun', 'spinning'],
    // Существительные.
    child: ['children'],
    man: ['men'],
    woman: ['women'],
    person: ['people'],
    foot: ['feet'],
    tooth: ['teeth'],
    mouse: ['mice'],
    goose: ['geese'],
    life: ['lives'],
    knife: ['knives'],
    wife: ['wives'],
    leaf: ['leaves'],
    half: ['halves'],
    shelf: ['shelves'],
    wolf: ['wolves'],
};

const VOWEL = /[aeiou]/;

/** Формы слова: само слово, неправильные формы, окончания -s / -es / -ed / -ing / 's по правилам. */
export function formsOf(lemma: string): Set<string> {
    const w = lemma.toLowerCase();
    const out = new Set([w, ...(IRREGULAR[w] ?? [])]);
    const add = (...xs: string[]) => xs.forEach((x) => out.add(x));
    add(`${w}'s`, `${w}s'`);
    if (/(s|x|z|ch|sh|o)$/.test(w)) add(`${w}es`);
    if (/[^aeiou]y$/.test(w)) add(`${w.slice(0, -1)}ies`, `${w.slice(0, -1)}ied`);
    add(`${w}s`);
    if (w.endsWith('e')) add(`${w}d`, `${w.slice(0, -1)}ing`, `${w}ing`);
    else add(`${w}ed`, `${w}ing`);
    if (w.endsWith('ie')) add(`${w.slice(0, -2)}ying`);
    // Удвоение согласной: stop → stopped, stopping; plan → planned.
    if (/[^aeiou][aeiou][bdfgklmnprtvz]$/.test(w) && w.length <= 5 && VOWEL.test(w)) add(`${w}${w.at(-1)}ed`, `${w}${w.at(-1)}ing`);
    return out;
}

/** Место слова токена: обычное слово (его формы) или заменитель — притяжательное, возвратное, sb / sth. */
type Slot =
    | { kind: 'word'; forms: Set<string> }
    | { kind: 'possessive' }
    | { kind: 'reflexive' }
    /** sb / sth: 1..max слов любого вида; в конце токена может не быть ничего (look forward to). */
    | { kind: 'any'; max: number }
    /** sb's: притяжательное или 1..3 слова, последнее с 's. */
    | { kind: 'anyPossessive' };

function slotsOf(token: string): Slot[] {
    return wordsOf(token).map(({ w }): Slot => {
        if (w === 'your' || w === "one's") return { kind: 'possessive' };
        if (w === 'yourself' || w === 'oneself') return { kind: 'reflexive' };
        if (w === 'sb' || w === 'somebody' || w === 'someone') return { kind: 'any', max: 3 };
        if (w === 'sth' || w === 'something') return { kind: 'any', max: 4 };
        if (w === "sb's" || w === "somebody's" || w === "someone's") return { kind: 'anyPossessive' };
        return { kind: 'word', forms: formsOf(w) };
    });
}

/** Заменитель sb / sth: на краях найденного места его слова не подсвечиваются (look forward to [seeing you]). */
const loose = (s: Slot) => s.kind === 'any' || s.kind === 'anyPossessive';

export type Span = [start: number, end: number];

/**
 * Все места токена в тексте, слева направо: слова подряд, у каждого — своя форма. Найдено — позиции
 * в тексте от первого до последнего подсвечиваемого слова; заменители sb / sth на краях не входят.
 */
export function locateAll(text: string, token: string): Span[] {
    const ws = wordsOf(text);
    const slots = slotsOf(token);
    if (!slots.length || slots.every(loose)) return [];
    const out: Span[] = [];

    // Слоты k.. с позиции i: конец совпадения и номера слов, занятых обычными слотами (для краёв).
    const match = (k: number, i: number, kept: number[]): number[] | null => {
        if (k === slots.length) return kept;
        const s = slots[k];
        const w = ws[i]?.w;
        switch (s.kind) {
            case 'word':
                return w !== undefined && s.forms.has(w) ? match(k + 1, i + 1, [...kept, i]) : null;
            case 'possessive':
                return w !== undefined && isPossessive(w) ? match(k + 1, i + 1, [...kept, i]) : null;
            case 'reflexive':
                return w !== undefined && REFLEXIVE.has(w) ? match(k + 1, i + 1, [...kept, i]) : null;
            case 'any': {
                // Последний слот токена может остаться пустым: ввод кончился раньше дополнения.
                if (k === slots.length - 1 && i >= ws.length) return kept;
                for (let n = 1; n <= s.max && i + n <= ws.length; n++) {
                    const r = match(k + 1, i + n, kept);
                    if (r) return r;
                }
                return null;
            }
            case 'anyPossessive':
                for (let n = 1; n <= 3 && i + n <= ws.length; n++) {
                    if (!isPossessive(ws[i + n - 1].w)) continue;
                    const r = match(k + 1, i + n, kept);
                    if (r) return r;
                }
                return null;
        }
    };

    for (let i = 0; i < ws.length; i++) {
        const kept = match(0, i, []);
        if (!kept?.length) continue;
        out.push([ws[kept[0]].start, ws[kept.at(-1)!].end]);
    }
    return out;
}

/** Первое место токена в тексте или null. */
export const locate = (text: string, token: string): Span | null => locateAll(text, token)[0] ?? null;

/**
 * Места групп кандидатов во фразе: сначала длинные токены (выражения), потом слова вне них; место,
 * пересекающее уже занятое, не берётся — берётся следующее вхождение. Не нашлось — группы нет в ответе:
 * её кандидаты стоят списком под фразой.
 */
export function placeAll(text: string, groups: { key: string; token: string }[]): Map<string, Span> {
    const out = new Map<string, Span>();
    const order = [...groups].sort((a, b) => wordsOf(b.token).length - wordsOf(a.token).length);
    const taken: Span[] = [];
    for (const g of order) {
        const free = locateAll(text, g.token).find(([s, e]) => taken.every(([ts, te]) => e <= ts || s >= te));
        if (!free) continue;
        taken.push(free);
        out.set(g.key, free);
    }
    return out;
}
