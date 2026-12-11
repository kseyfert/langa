#!/usr/bin/env bash
# Голоса Piper для синтеза речи (типы hear, stressear) — в data/tts-voices/ (в .gitignore).
# Список моделей — строки «model:» в content/pronunciation-in-use/voices.yaml; уже скачанные пропускаются.
# Архивы — релиз tts-models sherpa-onnx; лицензии моделей — data/tts-voices/README.md (копия — scripts/tts-voices.README.md).
#   bash scripts/tts-voices.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=data/tts-voices
BASE=https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models
mkdir -p "$DIR"
cp scripts/tts-voices.README.md "$DIR/README.md"
for model in $(sed -nE 's/^[[:space:]]*-?[[:space:]]*model:[[:space:]]*([A-Za-z0-9_-]+).*/\1/p' content/pronunciation-in-use/voices.yaml); do
    name="vits-piper-en_GB-$model"
    if [ -f "$DIR/$name/en_GB-$model.onnx" ]; then echo "есть: $model"; continue; fi
    echo "качаю: $model"
    curl -fsSL "$BASE/$name.tar.bz2" | tar xj -C "$DIR"
    # Фонемы даёт phonemizer в приложении — словари espeak внутри модели не нужны.
    rm -rf "$DIR/$name/espeak-ng-data"
done
