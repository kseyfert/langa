# Голоса синтеза речи (Piper, через sherpa-onnx)

Модели — из релиза `tts-models` репозитория k2-fsa/sherpa-onnx (`vits-piper-en_GB-<model>.tar.bz2`),
обучены проектом Piper (rhasspy/piper). Скачивает `scripts/tts-voices.sh` по списку
`content/pronunciation-in-use/voices.yaml`. Каталог `data/tts-voices/` — вне git.

Звук моделей обучен на чужих записях; условия — у исходных наборов данных:

| модель | набор данных | лицензия |
|---|---|---|
| vctk-medium | CSTR VCTK Corpus, University of Edinburgh — https://datashare.ed.ac.uk/handle/10283/3443 | CC BY 4.0 |
| alba-medium | Alba (CSTR, University of Edinburgh) — https://datashare.ed.ac.uk/handle/10283/3270 | CC BY 4.0 |
| northern_english_male-medium | Crowdsourced high-quality UK and Ireland English Dialect speech data set (Google) — http://www.openslr.org/83/ | CC BY-SA 4.0 |
| southern_english_female-medium | тот же набор OpenSLR 83 | CC BY-SA 4.0 |

Каждая модель лежит со своим `MODEL_CARD` (источник и лицензия). Код sherpa-onnx — Apache 2.0,
Piper — MIT, espeak-ng (внутри phonemizer) — GPL-3.0.
