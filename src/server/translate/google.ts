import { TaskError } from '@/server/tasks/types';
import type { Target } from './forms';

// Google Cloud Translation Basic (v2), модель NMT. Ключ — только здесь, на сервере: в ответ клиенту, в лог
// и в текст ошибки он не попадает (адрес с ключом не печатается, тексты ошибок Google — тоже).

const URL_V2 = 'https://translation.googleapis.com/language/translate/v2';
const SOURCE: Record<Target, Target> = { en: 'ru', ru: 'en' };

/** Ошибка Google → понятный текст. Тела ответа Google пользователю не показываем: там бывает номер проекта. */
export function googleError(status: number, body: unknown): string {
    const err = (body as { error?: { message?: string; status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } })?.error;
    const reasons = [...(err?.errors ?? []), ...(err?.details ?? [])].map((x) => x.reason ?? '');
    const has = (...rs: string[]) => reasons.some((r) => rs.includes(r));
    if (has('API_KEY_INVALID', 'keyInvalid', 'API_KEY_SERVICE_BLOCKED')) return 'Ключ Google Translate не подходит';
    if (has('SERVICE_DISABLED', 'accessNotConfigured')) return 'Cloud Translation API не включён в проекте Google';
    if (has('dailyLimitExceeded', 'quotaExceeded', 'rateLimitExceeded', 'userRateLimitExceeded', 'RATE_LIMIT_EXCEEDED', 'RESOURCE_EXHAUSTED')
        || (status === 403 && /limit|quota/i.test(err?.message ?? ''))
        || status === 429) return 'Дневной лимит перевода исчерпан — попробуй завтра';
    if (has('BILLING_DISABLED', 'billingNotEnabled')) return 'В проекте Google не включена оплата';
    if (status === 400 && /api key/i.test(err?.message ?? '')) return 'Ключ Google Translate не подходит';
    if (status === 403) return 'Google не дал доступ к переводу';
    return `Google Translate ответил ${status}`;
}

/** Перевод текста; направление — явно. Ошибки — TaskError с понятным текстом. */
export async function translate(text: string, target: Target): Promise<string> {
    const key = process.env.GOOGLE_TRANSLATE_KEY;
    if (!key) throw new TaskError('Нет ключа Google Translate (GOOGLE_TRANSLATE_KEY)');
    const res = await fetch(`${URL_V2}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // format: text — иначе Google вернёт HTML-сущности (&#39; вместо апострофа).
        body: JSON.stringify({ q: text, source: SOURCE[target], target, format: 'text', model: 'nmt' }),
        signal: AbortSignal.timeout(15_000),
    }).catch(() => { throw new TaskError('Нет связи с Google Translate'); });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new TaskError(googleError(res.status, data));
    const out = data?.data?.translations?.[0]?.translatedText;
    if (typeof out !== 'string') throw new TaskError('Google Translate вернул пустой ответ');
    return out;
}
