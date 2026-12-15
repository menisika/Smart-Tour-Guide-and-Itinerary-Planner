import { describe, expect, it } from 'vitest';

import {
  PiperSpeechSynthesis,
  SpeechSynthesisFailedError,
} from './piper-speech-synthesis.adapter.ts';

const request = {
  text: 'Ратуша стоит на площади Свободы.',
  language: 'ru',
  voice: 'ru_RU-dmitri-medium',
  pronunciationHints: [],
} as const;

describe('the free local synthesiser behind the speech port (ADR-0014)', () => {
  it('sends the text and the voice, and returns the audio it answers', async () => {
    const sent: { url: string; body: unknown }[] = [];
    const piper = new PiperSpeechSynthesis('http://piper:5000', (url, init) => {
      sent.push({ url: url as string, body: JSON.parse(init?.body as string) });
      return Promise.resolve(
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'audio/mp4', 'x-duration-ms': '2480' },
        }),
      );
    });
    const result = await piper.synthesize(request);
    expect(sent).toEqual([
      {
        url: 'http://piper:5000/synthesize',
        body: { text: request.text, voice: 'ru_RU-dmitri-medium' },
      },
    ]);
    expect(result).toEqual({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp4',
      voice: 'ru_RU-dmitri-medium',
      durationMs: 2480,
      billedCharacters: request.text.length,
    });
  });

  it('fails, naming why, when the synthesiser refuses or is not there', async () => {
    const refusing = new PiperSpeechSynthesis('http://piper:5000', () =>
      Promise.resolve(new Response('unknown voice', { status: 400 })),
    );
    await expect(refusing.synthesize(request)).rejects.toThrow(SpeechSynthesisFailedError);
    const absent = new PiperSpeechSynthesis('http://piper:5000', () =>
      Promise.reject(new TypeError('fetch failed')),
    );
    await expect(absent.synthesize(request)).rejects.toThrow(/did not answer: fetch failed/);
  });
});
