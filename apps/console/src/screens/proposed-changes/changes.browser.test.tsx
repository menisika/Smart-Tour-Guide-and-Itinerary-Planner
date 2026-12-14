import { supportedLocales, translate } from '@promenade/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import '../../ui/styles/fonts.css';
import '../../ui/tokens.generated.css';
import '../../ui/styles/console.css';
import { answersFor, CITY_ID } from '../testing/console-answers.ts';
import {
  APPLIED_ID,
  changesAnswers,
  CLOSURE_ID,
  emptyQueue,
  HELD_ID,
  HOURS_ID,
  PLACES,
  REFUSED_ID,
} from './testing/changes-answers.ts';
import { buttonNamed, check, open, posted, present, unmount, until } from './testing/harness.tsx';

/**
 * The queue of Proposed Changes (`console-changes`, D-04; S1.3-08) in a real
 * browser, in both languages and both themes, held to WCAG 2.2 level AA:
 * the queue with its held run, a closure with its evidence and why it waits,
 * a held run with its limits, an accepted change whose undo is refused,
 * nothing waiting, the queue failing and a role that does not open it; and
 * every answer of the Curator — accept, reject, edit and accept, a group at
 * once, a held run released — sent to its endpoint.
 */
afterEach(unmount);

const failed = { status: 500, body: { error: { code: 'server.unexpected', message: 'down' } } };
const refused = { status: 403, body: { error: { code: 'access.refused', message: 'role' } } };

describe.each(supportedLocales)('the queue of changes in "%s"', (locale) => {
  const say = (key: string, values?: Record<string, string | number>) =>
    translate(locale, key as never, values);
  const answers = () => ({ ...answersFor(['curator']), ...changesAnswers() });

  it('shows the queue: the held run first, the groups, and what was applied without a person', async () => {
    await check(locale, '/changes', answers(), say('console.changes.held.nothing-lead'));
    const text = document.body.textContent;
    expect(text).toContain(say('console.changes.group.held', { count: 1 }));
    expect(text).toContain(
      say('console.changes.group.low-risk', { sort: say('console.changes.sort.hours'), count: 2 }),
    );
    expect(text).toContain(say('console.changes.group.applied', { count: 2 }));
    // The navigation counts what waits.
    const nav = present(document.querySelector('a[href="/changes"]'), 'the item of the changes');
    expect(nav.textContent).toContain('4');
    expect(nav.getAttribute('aria-current')).toBe('page');
  });

  it('opens a closure beside its evidence, with the rule and why it waits', async () => {
    await check(locale, `/changes/${CLOSURE_ID}`, answers(), say('console.changes.why-lead'));
    const text = document.body.textContent;
    expect(text).toContain(say('console.changes.evidence'));
    expect(text).toContain('node/7001');
    expect(text).toContain(say('console.changes.why.opened-area'));
    expect(text).toContain(say('console.changes.rule.status'));
    expect(text).toContain(say('console.history.title'));
  });

  it('opens hours with another origin side by side', async () => {
    await check(locale, `/changes/${HOURS_ID}`, answers(), say('console.changes.others'));
    expect(document.body.textContent).toContain(say('console.changes.why.set-by-curator'));
  });

  it('opens a held run: nothing applied, the limits passed, what it holds', async () => {
    await check(locale, `/changes/held/${HELD_ID}`, answers(), say('console.changes.held.what'));
    const text = document.body.textContent;
    expect(text).toContain(say('console.changes.held.nothing-rest'));
    expect(text).toContain(say('console.changes.held.limit', { limit: '20' }));
    expect(text).toContain(say('console.changes.held.mass-lead'));
    expect(text).toContain(say('console.changes.held.release'));
  });

  it('says an accepted change cannot be undone, and offers to correct it with a new edit', async () => {
    await check(locale, `/changes/${REFUSED_ID}`, answers(), say('console.changes.cannot-undo'));
    const undo = present(buttonNamed(say('console.changes.undo')), 'the undo');
    expect(undo.disabled).toBe(true);
    await userEvent.click(present(buttonNamed(say('console.changes.fix')), 'the new edit'));
    await until(() => {
      expect(window.location.pathname).toBe(`/places/${PLACES.cottage.placeId}`);
    });
  });

  it('opens a change applied without a person, which can be undone', async () => {
    await check(locale, `/changes/${APPLIED_ID}`, answers(), say('console.changes.applied-lead'));
    expect(document.body.textContent).toContain(say('console.changes.can-undo'));
  });

  it('says nothing waits, with when the map is read again and what was applied', async () => {
    await check(
      locale,
      '/changes',
      {
        ...answers(),
        [`/api/console/cities/${CITY_ID}/changes`]: { status: 200, body: emptyQueue },
      },
      say('console.changes.empty.title'),
    );
    expect(document.body.textContent).toContain(say('console.changes.group.applied', { count: 2 }));
  });

  it('says when the queue cannot be read, with a way to try again', async () => {
    await check(
      locale,
      '/changes',
      { ...answers(), [`/api/console/cities/${CITY_ID}/changes`]: failed },
      say('console.changes.failed'),
    );
  });

  it('refuses a role that does not open the queue', async () => {
    await check(
      locale,
      '/changes',
      { ...answers(), [`/api/console/cities/${CITY_ID}/changes`]: refused },
      say('console.wrong-role.title'),
    );
  });

  it('accepts, rejects and edits and accepts a change, each on its endpoint', async () => {
    await open(locale, `/changes/${HOURS_ID}`, answers(), say('console.changes.others'));
    await userEvent.click(present(buttonNamed(say('console.changes.accept')), 'accept'));
    await until(() => {
      expect(document.body.textContent).toContain(say('console.changes.accepted-said'));
    });
    await userEvent.click(present(buttonNamed(say('console.changes.reject')), 'reject'));
    await until(() => {
      expect(document.body.textContent).toContain(say('console.changes.rejected-said'));
    });
    await userEvent.click(present(buttonNamed(say('console.changes.edit-accept')), 'edit'));
    const field = present(
      document.querySelector<HTMLInputElement>('.cs-queue-edit input'),
      'the field of the value',
    );
    await userEvent.fill(field, 'Mo-Fr 09:00-15:00');
    await userEvent.click(present(buttonNamed(say('console.changes.edit.save')), 'save'));
    await until(() => {
      expect(posted()).toHaveLength(3);
    });
    expect(posted()).toEqual([
      { path: `/api/console/changes/${HOURS_ID}/accept`, body: {} },
      { path: `/api/console/changes/${HOURS_ID}/reject`, body: {} },
      {
        path: `/api/console/changes/${HOURS_ID}/edit-accept`,
        body: { value: { openingHours: 'Mo-Fr 09:00-15:00', hoursConfidence: 'known' } },
      },
    ]);
  });

  it('accepts a low-risk group at once, naming every change of it', async () => {
    await open(locale, '/changes', answers(), say('console.changes.held.nothing-lead'));
    await userEvent.click(
      present(buttonNamed(say('console.changes.accept-group', { count: 2 })), 'accept all'),
    );
    await until(() => {
      expect(posted()).toEqual([
        {
          path: '/api/console/change-groups/accept',
          body: { groupId: '41:hours', recordIds: [HOURS_ID, '1004'] },
        },
      ]);
    });
  });

  it('releases a held run after asking', async () => {
    await open(locale, `/changes/held/${HELD_ID}`, answers(), say('console.changes.held.what'));
    await userEvent.click(present(buttonNamed(say('console.changes.held.release')), 'release'));
    const dialog = present(document.querySelector('dialog[open]'), 'the question');
    expect(dialog.textContent).toContain(say('console.changes.held.release-q'));
    const yes = present(
      [...dialog.querySelectorAll('button')].find(
        (button) => button.textContent.trim() === say('console.changes.held.release'),
      ),
      'yes',
    );
    await userEvent.click(yes);
    await until(() => {
      expect(document.body.textContent).toContain(say('console.changes.held.released-said'));
    });
    expect(posted()).toEqual([{ path: `/api/console/held-runs/${HELD_ID}/release`, body: {} }]);
  });
});
