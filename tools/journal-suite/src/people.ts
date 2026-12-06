/**
 * The person of a script: a Guest made directly in the Authentication
 * emulator of the compose environment, as the device makes one before its
 * first batch (ADR-0019, point 1). The product's own sign-in is S1.8-01.
 *
 * Each script has a person of its own, so that its saved Routes, its limits
 * of requests and its high-water marks are its alone. The emulator is shared
 * with the developer's environment: the suite removes the users it made, and
 * no others.
 */
import { randomUUID } from 'node:crypto';

export interface Person {
  readonly personId: string;
  readonly token: string;
}

export interface People {
  create(): Promise<Person>;
  /** Removes every person this source made. */
  removeAll(): Promise<void>;
}

/** The project of the local environment (`compose.yaml`); `demo-` never reaches a real one. */
const PROJECT_ID = 'demo-promenade';

function subjectOf(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
  ) as {
    sub?: unknown;
  };
  if (typeof payload.sub !== 'string') throw new Error('The emulator issued a token with no user.');
  return payload.sub;
}

/** Guests of the Authentication emulator at `host`, as `127.0.0.1:9099`. */
export function emulatorPeople(host: string): People {
  const api = `http://${host}/identitytoolkit.googleapis.com/v1`;
  const made = new Set<string>();

  const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${api}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      throw new Error(
        `The journal suite needs the Authentication emulator of the compose environment at ${host}: ${String(error)}`,
      );
    });
    if (!response.ok)
      throw new Error(
        `The emulator answered ${path} with ${response.status}: ${await response.text()}`,
      );
    return (await response.json()) as Record<string, unknown>;
  };

  return {
    async create() {
      // The emulator takes any key.
      const answer = await post('/accounts:signUp?key=emulator', { returnSecureToken: true });
      const token = answer['idToken'];
      if (typeof token !== 'string') throw new Error('The emulator issued no token.');
      const personId = subjectOf(token);
      made.add(personId);
      return { personId, token };
    },
    async removeAll() {
      for (const personId of made) {
        // As the owner of the project, which is how the emulator's own tools speak to it.
        await post(
          `/projects/${PROJECT_ID}/accounts:delete`,
          { localId: personId },
          { authorization: 'Bearer owner' },
        );
      }
      made.clear();
    },
  };
}

/**
 * People of a server that reads the subject of a token without checking it,
 * as the stand-in of the intake does in the suite's own tests.
 */
export function unsignedPeople(): People {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return {
    create() {
      const personId = randomUUID();
      return Promise.resolve({
        personId,
        token: `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: personId })}.`,
      });
    },
    removeAll: () => Promise.resolve(),
  };
}
