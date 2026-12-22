import { TaskError } from '@/server/tasks/types';

// Запросы словарика — route handlers, а не server actions (architecture.md, «Словарик»): Next отправляет
// server actions по очереди, и сборка карточек задержала бы проверку ответа и «Дальше» в сессии.

export const json = (body: unknown, status = 200) => Response.json(body, { status });

/** Ошибка — текстом для пользователя: TaskError как есть, остальное — с причиной, в лог целиком. */
export function failed(e: unknown, what: string): Response {
    if (e instanceof TaskError) return json({ error: e.message }, 422);
    console.error(e);
    return json({ error: `${what}: ${e instanceof Error ? e.message : String(e)}` }, 500);
}

/** Тело запроса — JSON-объект; иначе null. */
export async function body(req: Request): Promise<Record<string, unknown> | null> {
    const b = await req.json().catch(() => null);
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
}
