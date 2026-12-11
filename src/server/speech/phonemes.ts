// Фонемы espeak-ng (phonemizer, WASM) — один источник для проверки звука по Britfone и для
// синтеза: sherpa-onnx 2.x сам текст не фонемизирует, фонемы подаются ему готовыми.
// Без server-only: проверку звука гоняют и evals.

type Phonemize = (text: string, voice: string) => Promise<string[]>;

const EVENTS = ['uncaughtException', 'unhandledRejection'] as const;
let loaded: Promise<Phonemize> | null = null;

/**
 * Модуль грузится при первом вызове, а не при импорте. Emscripten внутри него вешает на процесс
 * обработчики uncaughtException и unhandledRejection, которые бросают дальше: в сервере любой
 * необработанный промис уронил бы процесс. Их снимаем сразу после загрузки.
 */
function load(): Promise<Phonemize> {
    loaded ??= (async () => {
        const before = new Map(EVENTS.map((e) => [e, new Set(process.listeners(e))]));
        const m = await import('phonemizer');
        for (const e of EVENTS) {
            for (const l of process.listeners(e)) if (!before.get(e)!.has(l)) process.removeListener(e, l as (...a: unknown[]) => void);
        }
        return m.phonemize;
    })();
    return loaded;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Фонемы текста голосом espeak: строка на весь текст (предложения phonemizer не делит).
 * Вызовы — по очереди: WASM-модуль один на процесс, а голос он переключает на каждом вызове.
 */
export function phonemes(text: string, voice: string): Promise<string[]> {
    const run = queue.then(async () => (await load())(text, voice));
    queue = run.catch(() => undefined);
    return run;
}
