import type { HandoverSystem } from './system-type';

/** Copies text the older way: selected in a field of its own, and copied by the browser's command. */
function copyBySelection(text: string): void {
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the one way left on a page that is not secure
  const done = document.execCommand('copy');
  field.remove();
  if (!done) throw new Error('The browser did not copy.');
}

/** Follows `address` through an anchor of its own: in a new tab when `tab`, otherwise as a download. */
function follow(
  address: string,
  how: { readonly tab: true } | { readonly download: string },
): void {
  const anchor = document.createElement('a');
  anchor.href = address;
  anchor.rel = 'noopener noreferrer';
  if ('tab' in how) anchor.target = '_blank';
  else anchor.download = how.download;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * Handing a Route over in a browser: a link opens in a new tab, where a phone
 * hands it on to the map application that takes it; a file is downloaded.
 * The web has no share sheet of its own to hand a link to.
 *
 * A link is followed by an anchor rather than `window.open`: opened with no
 * opener, `window.open` answers `null` whether or not a tab opened, so a page
 * could not tell a blocked tab from an opened one, and leaving the page to
 * the other application would lose the Route Page a person came from.
 */
export const handoverSystem: HandoverSystem = {
  openLink: (address) => {
    follow(address, { tab: true });
    return Promise.resolve();
  },
  saveFile: (file) => {
    const address = URL.createObjectURL(new Blob([file.text], { type: file.mediaType }));
    follow(address, { download: file.fileName });
    // The browser reads the blob once the click is handled; the address is let
    // go well after, as some browsers start the download a moment later.
    setTimeout(() => {
      URL.revokeObjectURL(address);
    }, 60_000);
    return Promise.resolve();
  },
  copy: async (text) => {
    // The Clipboard API is given to a secure page only; a phone that opened
    // the local environment over the network (`compose.lan.yaml`) has none.
    if (window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    copyBySelection(text);
  },
  shareLink: null,
};
