import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    // Синтез речи: нативный аддон sherpa-onnx и espeak-ng в WASM (phonemizer) — как есть из node_modules, без сборщика.
    // PDF статьи: pdfmake (pdfkit читает свои файлы с диска) и fontkit — тоже как есть.
    serverExternalPackages: ['sherpa-onnx-node', 'phonemizer', 'pdfmake', 'fontkit'],
    // Шрифты PDF читаются по пути от process.cwd() — сборщик их не видит; без этого их не было бы в сборке.
    outputFileTracingIncludes: {
        '/api/units/*/pdf': ['./node_modules/@expo-google-fonts/inter-tight/{400Regular,500Medium,600SemiBold}/*.ttf'],
    },
    // Путь к шрифтам собран из частей — трассировщик берёт всю папку пакета (18 начертаний); нужны три.
    // Ключ — глоб по пути маршрута: [id] в нём читался бы как класс символов, поэтому *.
    outputFileTracingExcludes: {
        '/api/units/*/pdf': [
            './node_modules/@expo-google-fonts/inter-tight/{100,200,300,700,800,900}*/**',
            './node_modules/@expo-google-fonts/inter-tight/*_Italic/**',
        ],
    },
};

export default nextConfig;
