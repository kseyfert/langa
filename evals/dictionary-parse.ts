// Случаи разбора ввода словарика (specs/dictionary-spec.md, «Разбор»): сравнение кодом, без судьи и Langfuse.
//   npm run eval:dictionary -- [--repeat N]
// Случаи — content/dictionary/evals/parse-cases.yaml. Только вызов модели (parseText): база не нужна.
import fs from 'node:fs';
import { parse } from 'yaml';
import { contentPath } from '../src/server/content/settings';
import { dictionaryPrompt, parseText, type ParseResult } from '../src/server/dictionary';
import { tokenKey } from '../src/server/dictionary/normalize';

type Expect = {
    checked?: string[];
    unchecked?: string[];
    absent?: string[];
    count?: number;
    meanings?: { token: string; min: number };
    meaning?: { token: string; ru: string };
    types?: { token: string; list: string[] };
    warning?: boolean;
};
type Case = { id: string; text: string; expect: Expect };

/** Несовпадения с ожиданием; пусто — случай прошёл. */
export function problems(r: ParseResult, e: Expect): string[] {
    const out: string[] = [];
    const with_ = (t: string) => r.candidates.filter((c) => tokenKey(c.token) === tokenKey(t));
    for (const t of e.checked ?? []) if (!with_(t).some((c) => c.checked)) out.push(`нет отмеченного «${t}»`);
    for (const t of e.unchecked ?? []) if (with_(t).some((c) => c.checked)) out.push(`«${t}» отмечен`);
    for (const t of e.absent ?? []) if (with_(t).length) out.push(`есть «${t}»`);
    if (e.count != null && r.candidates.length !== e.count) out.push(`кандидатов ${r.candidates.length}, ждали ${e.count}`);
    if (e.meanings && with_(e.meanings.token).length < e.meanings.min) out.push(`значений «${e.meanings.token}» ${with_(e.meanings.token).length}, ждали от ${e.meanings.min}`);
    if (e.meaning) {
        const re = new RegExp(e.meaning.ru, 'i');
        if (!with_(e.meaning.token).some((c) => c.checked && re.test(c.meaning_ru))) out.push(`у отмеченного «${e.meaning.token}» значение не /${e.meaning.ru}/`);
    }
    if (e.types) {
        const have = new Set(with_(e.types.token).map((c) => c.type));
        const miss = e.types.list.filter((t) => !have.has(t as never));
        if (miss.length) out.push(`у «${e.types.token}» нет типов ${miss.join(', ')}`);
    }
    if (e.warning != null && !!r.warning !== e.warning) out.push(e.warning ? 'нет предупреждения' : 'лишнее предупреждение');
    return out;
}

const show = (r: ParseResult) => [
    ...r.candidates.map((c) => `${c.checked ? '✓' : '·'} ${c.token} (${c.type}) — ${c.meaning_ru}${c.existing.length ? ` [уже есть: ${c.existing.length}]` : ''}`),
    ...(r.warning ? [`! ${r.warning.message_ru} → ${r.warning.correction}`] : []),
];

async function main() {
    const r = process.argv.indexOf('--repeat');
    const repeat = r >= 0 ? Number(process.argv[r + 1]) : 1;
    if (!Number.isInteger(repeat) || repeat < 1) throw new Error('npm run eval:dictionary -- [--repeat N]');
    const { cases } = parse(fs.readFileSync(contentPath('dictionary', 'evals', 'parse-cases.yaml'), 'utf8')) as { cases: Case[] };
    console.log(`${dictionaryPrompt('parse').version}, случаев ${cases.length} × ${repeat}\n`);
    const runs = await Promise.all(cases.flatMap((c) => Array.from({ length: repeat }, async (_, k) => {
        try {
            const res = await parseText(c.text);
            return { c, k, res, fail: problems(res, c.expect) };
        } catch (e) {
            return { c, k, res: null, fail: [`ошибка: ${e instanceof Error ? e.message : String(e)}`] };
        }
    })));
    let failed = 0;
    for (const { c, k, res, fail } of runs) {
        if (fail.length) failed++;
        console.log(`${fail.length ? '✖' : '✔'} ${c.id}${repeat > 1 ? ` · повтор ${k + 1}` : ''} — «${c.text}»`);
        for (const line of res ? show(res) : []) console.log(`    ${line}`);
        for (const p of fail) console.log(`    ✖ ${p}`);
    }
    console.log(`\nпрошло ${runs.length - failed} из ${runs.length}`);
    process.exit(failed ? 1 : 0);
}

void main();
