import { translate } from '@/server/translate/google';
import { targetOf, verbForms } from '@/server/translate/forms';
import { body, failed, json } from '../dictionary/respond';

/** Длиннее — не переводим: виджет для слов и коротких текстов, а лимит Google считается по символам. */
const MAX_CHARS = 5000;

/**
 * Переводчик: POST { text } → { translation, forms? }. Route handler, а не server action — по той же
 * причине, что у словарика (architecture.md): перевод не должен вставать в очередь перед «Дальше» в сессии.
 */
export async function POST(req: Request) {
    const b = await body(req);
    const text = typeof b?.text === 'string' ? b.text.trim() : '';
    if (!text) return json({ error: 'Пустой ввод' }, 400);
    if (text.length > MAX_CHARS) return json({ error: `Слишком длинный текст: больше ${MAX_CHARS} символов` }, 400);
    try {
        const translation = await translate(text, targetOf(text));
        const forms = verbForms(text, translation);
        return json(forms ? { translation, forms } : { translation });
    } catch (e) {
        return failed(e, 'Не получилось перевести');
    }
}
