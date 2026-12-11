import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
    // Синтез речи: нативный аддон sherpa-onnx и espeak-ng в WASM (phonemizer) — как есть из node_modules, без сборщика.
    serverExternalPackages: ['sherpa-onnx-node', 'phonemizer'],
};

export default nextConfig;
