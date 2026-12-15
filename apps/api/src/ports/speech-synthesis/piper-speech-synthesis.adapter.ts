import type {
  SpeechSynthesis,
  SpeechSynthesisRequest,
  SpeechSynthesisResult,
} from './speech-synthesis.port.ts';

/** How long one sentence may take to be spoken by the local synthesiser. */
const WAIT_MS = 60_000;

/** The synthesiser refused or could not be reached; nothing was stored. */
export class SpeechSynthesisFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpeechSynthesisFailedError';
  }
}

/**
 * The free local synthesiser behind the speech port (S1.11-01; ADR-0014,
 * point 1): Piper, in the service of `docker/piper`, reached over HTTP at the
 * address configuration names. It answers AAC, mono, in an M4A container
 * (point 5). Piper reads no pronunciation hints: a name it misreads is
 * spelled for it by the dictionary of S1.5-01.
 */
export class PiperSpeechSynthesis implements SpeechSynthesis {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async synthesize(request: SpeechSynthesisRequest): Promise<SpeechSynthesisResult> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/synthesize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: request.text, voice: request.voice }),
        signal: AbortSignal.timeout(WAIT_MS),
      });
    } catch (cause) {
      throw new SpeechSynthesisFailedError(
        `The local synthesiser did not answer: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
    if (!response.ok) {
      throw new SpeechSynthesisFailedError(
        `The local synthesiser refused (${String(response.status)}): ${(await response.text()).slice(0, 300)}`,
      );
    }
    const duration = Number(response.headers.get('x-duration-ms'));
    return {
      audio: new Uint8Array(await response.arrayBuffer()),
      mediaType: 'audio/mp4',
      voice: request.voice,
      ...(Number.isInteger(duration) && duration > 0 ? { durationMs: duration } : {}),
      billedCharacters: request.text.length,
    };
  }
}
