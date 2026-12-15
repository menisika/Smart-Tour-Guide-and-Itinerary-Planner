# The free local speech synthesiser behind the speech port (S1.11-01; ADR-0014).
# Piper runs in a service of its own and is reached over HTTP, so the API's
# image carries none of it. Its voices are chosen by configuration; the image
# holds the two the show uses, each under a licence that allows reuse:
# ru_RU-dmitri-medium (dataset CC0) and en_GB-alba-medium (dataset CC BY 4.0).
FROM python:3.12-slim

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir piper-tts==1.3.0

ARG VOICES="ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium en/en_GB/alba/medium/en_GB-alba-medium"
RUN mkdir -p /voices && for voice in $VOICES; do \
      name=$(basename "$voice"); \
      curl -fsSL -o "/voices/$name.onnx" "https://huggingface.co/rhasspy/piper-voices/resolve/main/$voice.onnx" && \
      curl -fsSL -o "/voices/$name.onnx.json" "https://huggingface.co/rhasspy/piper-voices/resolve/main/$voice.onnx.json"; \
    done

COPY server.py /srv/server.py
EXPOSE 5000
USER nobody
CMD ["python", "/srv/server.py"]
