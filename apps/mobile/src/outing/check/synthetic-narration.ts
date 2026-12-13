/**
 * The synthetic Narrations of the test area: sound made on the phone, with no
 * voice and no model, so that they cost nothing and need no file shipped.
 * Each says which Place it belongs to by the number of its beeps — three
 * beeps, the Story of the third Place — at its start and at its end, with a
 * slow tune between, forty seconds in all: long enough to hear that it
 * started by itself, to pause it from the lock screen and to cross the half
 * the Visit rule counts.
 *
 * It is a WAV file, 16-bit mono: the device plays it from a file as it will
 * play the AAC Narrations of a Route Pack.
 */
export const NARRATION_SAMPLE_RATE = 8000;
export const NARRATION_SECONDS = 40;

const BEEP_HZ = 880;
const BEEP_SECONDS = 0.18;
const BEEP_GAP_SECONDS = 0.14;
const PAUSE_SECONDS = 0.6;
const NOTE_SECONDS = 0.45;
const LOUDNESS = 0.3;
/** Semitones of a major chord with its octave: the tune walks up and down it. */
const CHORD = [0, 4, 7, 12, 7, 4];

/** The tone of one moment of a sine with soft edges, so that no note clicks. */
function tone(hz: number, t: number, length: number): number {
  const edge = Math.min(1, t / 0.02, (length - t) / 0.02);
  return Math.sin(2 * Math.PI * hz * t) * Math.max(0, edge);
}

/** The samples of the Narration of the Place with this number, from 1. */
export function narrationSamples(placeNumber: number): Float32Array {
  const rate = NARRATION_SAMPLE_RATE;
  const samples = new Float32Array(rate * NARRATION_SECONDS);
  const beeps = Math.max(1, Math.trunc(placeNumber));
  const beepsSeconds = beeps * (BEEP_SECONDS + BEEP_GAP_SECONDS);
  // Each Place has a tune of its own: its chord starts a step higher.
  const rootHz = 220 * 2 ** ((2 * (beeps - 1)) / 12);

  for (let index = 0; index < samples.length; index += 1) {
    const t = index / rate;
    const fromEnd = NARRATION_SECONDS - t;
    let value = 0;

    const inBeeps = t < beepsSeconds ? t : fromEnd <= beepsSeconds ? beepsSeconds - fromEnd : -1;
    if (inBeeps >= 0) {
      const within = inBeeps % (BEEP_SECONDS + BEEP_GAP_SECONDS);
      if (within < BEEP_SECONDS) value = tone(BEEP_HZ, within, BEEP_SECONDS);
    } else {
      const tuneStart = beepsSeconds + PAUSE_SECONDS;
      const tuneEnd = NARRATION_SECONDS - beepsSeconds - PAUSE_SECONDS;
      if (t >= tuneStart && t < tuneEnd) {
        const sinceStart = t - tuneStart;
        const note = Math.floor(sinceStart / NOTE_SECONDS);
        const semitone = CHORD[note % CHORD.length] ?? 0;
        value = 0.6 * tone(rootHz * 2 ** (semitone / 12), sinceStart % NOTE_SECONDS, NOTE_SECONDS);
      }
    }
    samples[index] = value * LOUDNESS;
  }
  return samples;
}

/** The samples as a WAV file: RIFF, PCM, 16-bit, mono. */
export function wavOf(samples: Float32Array, rate = NARRATION_SAMPLE_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(at + index, value.charCodeAt(index));
    }
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + index * 2, Math.round(clipped * 32_767), true);
  });
  return bytes;
}

/** The size of each Narration file, in bytes: what tells a written file from a broken one. */
export const NARRATION_BYTES = 44 + NARRATION_SAMPLE_RATE * NARRATION_SECONDS * 2;
