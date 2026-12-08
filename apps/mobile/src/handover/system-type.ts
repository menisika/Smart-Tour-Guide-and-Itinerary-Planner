import type { HandoverFile } from '@promenade/geo';

/**
 * What handing a Route over asks of the system it runs on (`EDT-9`): a phone
 * (`system.ts`) or a browser (`system.web.ts`). A test replaces it, so that
 * the actions are proven without opening anything.
 */
export interface HandoverSystem {
  /** Opens a link through the operating system: in the map application where one takes it. */
  readonly openLink: (address: string) => Promise<void>;
  /** Hands a file to the system's share sheet on a phone; downloads it in a browser. */
  readonly saveFile: (file: HandoverFile) => Promise<void>;
  /** Puts text on the clipboard. */
  readonly copy: (text: string) => Promise<void>;
  /** Hands a link to the system's share sheet; `null` where there is none to hand it to (the web). */
  readonly shareLink: ((address: string, title: string) => Promise<void>) | null;
}
