// Фото в полях статьи: имя файла, проверка JPEG, сохранение по хешу, путь без выхода из папки.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PHOTO_NAME, photoUrl } from './article';
import { deletePhoto, jpegSize, MAX_PHOTO_BYTES, PhotoError, photoDataUrl, photoPath, savePhoto } from './photos';

const JPEG = new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'photo.jpg')));
const HASH = 'a'.repeat(64);

test('имя фото — только <sha-256>.jpg', () => {
    assert.ok(PHOTO_NAME.test(`${HASH}.jpg`));
    for (const bad of [`${HASH}.png`, `${HASH.toUpperCase()}.jpg`, `${HASH.slice(1)}.jpg`, `../${HASH}.jpg`, `${HASH}.jpg/x`, 'x.jpg', '']) {
        assert.equal(PHOTO_NAME.test(bad), false, bad);
        assert.equal(photoPath(bad, '/d'), null, bad);
    }
    assert.equal(photoPath(`${HASH}.jpg`, '/d'), `/d/${HASH}.jpg`);
    assert.equal(photoUrl(`${HASH}.jpg`), `/api/photos/${HASH}.jpg`);
});

test('JPEG: настоящий — размеры; PNG, обрезанный, без кадра, подделка с SOI — нет', () => {
    assert.deepEqual(jpegSize(JPEG), { width: 64, height: 48 });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    assert.equal(jpegSize(png), null);
    assert.equal(jpegSize(JPEG.subarray(0, JPEG.length - 10)), null);
    // SOI + мусор + EOI: сегментов нет.
    assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0x3c, 0x73, 0x63, 0x72, 0xff, 0xd9])), null);
    // SOI + APP0 + SOS без SOF.
    assert.equal(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xda, 0, 2, 0xff, 0xd9])), null);
    assert.equal(jpegSize(new Uint8Array()), null);
});

test('сохранение: имя — хеш содержимого, повтор — тот же файл; не JPEG и большой — ошибка; удаление', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
    try {
        const name = savePhoto(JPEG, dir);
        assert.ok(PHOTO_NAME.test(name));
        assert.equal(savePhoto(JPEG, dir), name);
        assert.deepEqual(fs.readdirSync(dir), [name]);
        assert.ok(photoDataUrl(name, dir)!.startsWith('data:image/jpeg;base64,/9j/'));
        assert.throws(() => savePhoto(new TextEncoder().encode('<svg/>'), dir), PhotoError);
        const big = new Uint8Array(MAX_PHOTO_BYTES + 1);
        big.set(JPEG);
        assert.throws(() => savePhoto(big, dir), /больше 4 МБ/);
        deletePhoto(name, dir);
        deletePhoto(name, dir);
        assert.deepEqual(fs.readdirSync(dir), []);
        assert.equal(photoDataUrl(name, dir), null);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
