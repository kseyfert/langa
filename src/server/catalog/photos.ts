import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PHOTO_NAME } from './article';

// Фото в полях статьи (catalog-spec.md, «Поля ответов», photo): файл data/article-photos/<sha-256>.jpg, в
// article_answers.value — его имя. Браузер уже уменьшил фото и пересохранил в JPEG (без EXIF); сервер проверяет,
// что пришёл правда JPEG и не больше MAX_PHOTO_BYTES. Папку не восстановить: копии нигде нет, в отличие от кеша
// звука. Без server-only: проверки — в тестах.

/** 1600px по длинной стороне в JPEG — обычно 200–700 КБ; предел с запасом, но не для исходников с камеры. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
/** Больше по стороне браузер не присылает (1600); предел — против чужих файлов в обход поля. */
const MAX_SIDE = 4000;

export const PHOTO_DIR = path.join(process.cwd(), 'data', 'article-photos');

/** Ошибка проверки фото: текст — для пользователя. */
export class PhotoError extends Error {}

/**
 * Правда ли JPEG: SOI в начале, EOI в конце, а между ними — цепочка сегментов до SOS с кадром (SOF) разумных
 * размеров. Только заголовки, без декодирования: подделку под JPEG так не пропустить, а битые данные кадра
 * испортят лишь саму картинку. Размеры — { width, height }; не JPEG — null.
 */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
    let size: { width: number; height: number } | null = null;
    let i = 2;
    while (i + 4 <= b.length) {
        if (b[i] !== 0xff) return null;
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }                         // заполнитель перед маркером
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; } // маркеры без длины
        const len = (b[i + 2] << 8) | b[i + 3];
        if (len < 2 || i + 2 + len > b.length) return null;
        // SOF0–SOF15, кроме DHT (C4), JPG (C8) и DAC (CC).
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
            if (len < 7) return null;
            size = { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
        }
        if (m === 0xda) {
            if (!size || !size.width || !size.height || size.width > MAX_SIDE || size.height > MAX_SIDE) return null;
            return size;
        }
        i += 2 + len;
    }
    return null;
}

/** Проверить и сохранить фото; имя — хеш содержимого: то же фото второй раз — тот же файл. */
export function savePhoto(bytes: Uint8Array, dir = PHOTO_DIR): string {
    if (bytes.length > MAX_PHOTO_BYTES) throw new PhotoError(`Фото больше ${MAX_PHOTO_BYTES / 1024 / 1024} МБ`);
    if (!jpegSize(bytes)) throw new PhotoError('Это не JPEG');
    const name = `${crypto.createHash('sha256').update(bytes).digest('hex')}.jpg`;
    const file = path.join(/*turbopackIgnore: true*/ dir, name);
    if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
        fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
        // Через временный файл: оборванная запись не оставит битое фото под настоящим именем.
        const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(/*turbopackIgnore: true*/ tmp, bytes);
        fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
    }
    return name;
}

/** Путь к фото по имени; имя не того вида — null (в путь не попадёт ни «..», ни «/»). */
export function photoPath(name: string, dir = PHOTO_DIR): string | null {
    return PHOTO_NAME.test(name) ? path.join(/*turbopackIgnore: true*/ dir, name) : null;
}

/** Удалить файл фото; нет файла — ничего. Ссылки на него проверяет вызывающий. */
export function deletePhoto(name: string, dir = PHOTO_DIR): void {
    const file = photoPath(name, dir);
    if (file) fs.rmSync(/*turbopackIgnore: true*/ file, { force: true });
}

/** Содержимое фото как data: URL для pdfmake (доступ pdfmake к диску не расширяется); нет файла — null. */
export function photoDataUrl(name: string, dir = PHOTO_DIR): string | null {
    const file = photoPath(name, dir);
    if (!file || !fs.existsSync(/*turbopackIgnore: true*/ file)) return null;
    return `data:image/jpeg;base64,${fs.readFileSync(/*turbopackIgnore: true*/ file).toString('base64')}`;
}
