// Фото для поля photo статьи (catalog-spec.md, «Поля ответов»): до отправки браузер уменьшает снимок до
// PHOTO_MAX_SIDE по длинной стороне и пересохраняет в JPEG. Файл меньше, а EXIF (с координатами съёмки) не
// переживает перерисовку на canvas. Поворот снимка из EXIF учитывается при чтении (imageOrientation).

export const PHOTO_MAX_SIDE = 1600;
const QUALITY = 0.85;

/** Браузер не открыл файл: HEIC с iPhone Chrome не читает. */
const UNREADABLE = 'Браузер не открыл это фото. Если это HEIC с iPhone — сохрани его в JPEG (например, «Экспорт» '
    + 'в Фото или снимок экрана) и выбери снова.';

/** Размер в пределах max по длинной стороне; меньше — как есть (не растягиваем). */
export function fitSize(w: number, h: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
    const k = Math.min(1, max / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Файл картинки → JPEG не больше PHOTO_MAX_SIDE, с учётом поворота из EXIF, без метаданных. */
export async function preparePhoto(file: Blob): Promise<Blob> {
    let bmp: ImageBitmap;
    try {
        bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
        throw new Error(UNREADABLE);
    }
    try {
        const { width, height } = fitSize(bmp.width, bmp.height);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const g = canvas.getContext('2d');
        if (!g) throw new Error('Браузер не дал нарисовать фото');
        // Прозрачное (PNG со скриншота) в JPEG стало бы чёрным — подложка белая.
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, width, height);
        g.imageSmoothingQuality = 'high';
        g.drawImage(bmp, 0, 0, width, height);
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', QUALITY));
        if (!blob) throw new Error('Браузер не сохранил фото в JPEG');
        return blob;
    } finally {
        bmp.close();
    }
}
