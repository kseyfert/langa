import { parseInput } from '@/server/dictionary';
import { body, failed, json } from '../respond';

/** Разбор ввода словарика: POST { text } → ParseResult. В базу ничего не пишет. */
export async function POST(req: Request) {
    const b = await body(req);
    if (typeof b?.text !== 'string' || !b.text.trim()) return json({ error: 'Пустой ввод' }, 400);
    try {
        return json(await parseInput(b.text));
    } catch (e) {
        return failed(e, 'Не получилось разобрать');
    }
}
