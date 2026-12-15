"""The free local speech synthesiser's HTTP face (S1.11-01; ADR-0014).

POST /synthesize with {"text": ..., "voice": ...} answers AAC, mono, in an M4A
container (ADR-0014, point 5), its length in milliseconds in the header
X-Duration-Ms. GET /health answers 200 when the voices are in place.
"""

import json
import os
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VOICES = "/voices"
LONGEST_TEXT = 2000


def voices():
    return sorted(name[: -len(".onnx")] for name in os.listdir(VOICES) if name.endswith(".onnx"))


def synthesize(text, voice):
    with tempfile.TemporaryDirectory() as folder:
        wav = os.path.join(folder, "speech.wav")
        m4a = os.path.join(folder, "speech.m4a")
        subprocess.run(
            ["piper", "-m", os.path.join(VOICES, voice + ".onnx"), "-f", wav],
            input=text.encode("utf-8"),
            check=True,
            capture_output=True,
        )
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-i", wav, "-ac", "1", "-c:a", "aac", "-b:a", "64k", m4a],
            check=True,
            capture_output=True,
        )
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", m4a],
            check=True,
            capture_output=True,
        )
        with open(m4a, "rb") as file:
            return file.read(), round(float(probe.stdout.decode().strip()) * 1000)


class Handler(BaseHTTPRequestHandler):
    def answer(self, status, body, media_type, headers=None):
        self.send_response(status)
        self.send_header("content-type", media_type)
        self.send_header("content-length", str(len(body)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def refuse(self, status, why):
        self.answer(status, json.dumps({"error": why}).encode(), "application/json")

    def do_GET(self):
        if self.path == "/health" and voices():
            self.answer(200, json.dumps({"voices": voices()}).encode(), "application/json")
        else:
            self.refuse(404, "not found")

    def do_POST(self):
        if self.path != "/synthesize":
            return self.refuse(404, "not found")
        try:
            request = json.loads(self.rfile.read(int(self.headers.get("content-length", "0"))))
            text, voice = str(request["text"]).strip(), str(request["voice"])
        except (ValueError, KeyError, TypeError):
            return self.refuse(400, "a JSON body with text and voice")
        if not text or len(text) > LONGEST_TEXT:
            return self.refuse(400, "text of 1 to %d characters" % LONGEST_TEXT)
        if voice not in voices():
            return self.refuse(400, "unknown voice")
        try:
            audio, duration = synthesize(text, voice)
        except subprocess.CalledProcessError as failure:
            return self.refuse(500, (failure.stderr or b"").decode("utf-8", "replace")[-500:])
        self.answer(200, audio, "audio/mp4", {"x-duration-ms": str(duration)})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "5000"))), Handler).serve_forever()
