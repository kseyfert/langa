// sherpa-onnx-node типов не поставляет; здесь — только то, чем пользуется синтез (server/speech/synth.ts).
declare module 'sherpa-onnx-node' {
    export type GeneratedAudio = { samples: Float32Array; sampleRate: number };
    export type OfflineTtsConfig = {
        model: { vits: { model: string; tokens: string; lexicon?: string }; numThreads?: number; provider?: string; debug?: number };
        maxNumSentences?: number;
    };
    export class OfflineTts {
        static createAsync(config: OfflineTtsConfig): Promise<OfflineTts>;
        numSpeakers: number;
        sampleRate: number;
        generateAsync(req: {
            text: string; sid: number; speed: number;
            generationConfig?: { sid?: number; speed?: number; silenceScale?: number; phonemeCodepoints?: number[][] };
        }): Promise<GeneratedAudio>;
    }
    export function writeWave(file: string, wave: GeneratedAudio): void;
}
