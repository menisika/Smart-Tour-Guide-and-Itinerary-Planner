import { describe, expect, it } from 'vitest';

import { candidateAddresses, settingsOf, UsageError } from './settings.ts';

const LAN = { PROMENADE_LAN_ADDRESS: '192.0.2.10' };

describe('what the tool is run with', () => {
  it('follows the defaults of compose.yaml, on this machine and on the network', () => {
    const settings = settingsOf([], LAN);
    expect(settings).toMatchObject({
      api: 'http://127.0.0.1:8080',
      phoneApi: 'http://192.0.2.10:8080',
      authEmulatorHost: '127.0.0.1:9099',
      phoneStore: 'http://192.0.2.10:8333',
      bucket: {
        endpoint: 'http://127.0.0.1:8333',
        name: 'promenade-public',
        accessKeyId: 'promenade-local',
      },
      stops: 20,
      cityId: null,
      from: null,
      pageId: null,
    });
  });

  it('follows the ports a second environment is moved to, and PROMENADE_API before its port', () => {
    const moved = settingsOf([], {
      ...LAN,
      PROMENADE_API_PORT: '8280',
      PROMENADE_FIREBASE_AUTH_PORT: '9299',
      PROMENADE_OBJECT_STORAGE_PORT: '8533',
    });
    expect(moved).toMatchObject({
      api: 'http://127.0.0.1:8280',
      phoneApi: 'http://192.0.2.10:8280',
      authEmulatorHost: '127.0.0.1:9299',
      phoneStore: 'http://192.0.2.10:8533',
    });
    expect(
      settingsOf([], { ...LAN, PROMENADE_API: 'http://localhost:8380/', PROMENADE_API_PORT: '1' }),
    ).toMatchObject({ api: 'http://localhost:8380', phoneApi: 'http://192.0.2.10:8380' });
  });

  it('puts an IPv6 address of the network in brackets', () => {
    expect(settingsOf([], { PROMENADE_LAN_ADDRESS: 'fd00::10' })).toMatchObject({
      phoneApi: 'http://[fd00::10]:8080',
    });
  });

  it('takes the city, the number of stops, the start, a Route Page and a folder', () => {
    expect(
      settingsOf(
        [
          '--city',
          'some-city',
          '--stops',
          '12',
          '--from',
          '10.5,-20.25',
          '--page',
          '0B6F4D8E-5A51-4C39-9A0E-2A1F6B3D7C10',
          '--locale',
          'en',
          '--out',
          'folder',
        ],
        LAN,
      ),
    ).toMatchObject({
      cityId: 'some-city',
      stops: 12,
      from: { latitude: 10.5, longitude: -20.25 },
      pageId: '0b6f4d8e-5a51-4c39-9a0e-2a1f6b3d7c10',
      locale: 'en',
      out: 'folder',
    });
  });

  it('asks for the address of the machine on the network before anything else', () => {
    expect(() => settingsOf([], {})).toThrow(UsageError);
    expect(() => settingsOf([], { PROMENADE_LAN_ADDRESS: ' ' })).toThrow(/PROMENADE_LAN_ADDRESS/);
  });

  it('refuses what it cannot use', () => {
    for (const argv of [
      ['--stops', '1'],
      ['--stops', '2.5'],
      ['--stops', '41'],
      ['--from', '95,10'],
      ['--from', '10'],
      ['--from', '1,2,3'],
      ['--page', 'not-a-page'],
      ['--colour', 'red'],
      ['positional'],
    ]) {
      expect(() => settingsOf(argv, LAN), argv.join(' ')).toThrow(UsageError);
    }
  });

  it('answers --help without asking for anything', () => {
    expect(settingsOf(['--help'], {})).toBe('help');
  });

  it('lists the machine’s own addresses for the message, not its loopback nor Docker’s bridges', () => {
    expect(
      candidateAddresses({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        wlan0: [
          { address: '192.0.2.10', family: 'IPv4', internal: false },
          { address: 'fe80::1', family: 'IPv6', internal: false },
        ],
        docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
        'br-4db0f48077b3': [{ address: '172.19.0.1', family: 'IPv4', internal: false }],
        en0: [{ address: '198.51.100.7', family: 'IPv4', internal: false }],
      }),
    ).toEqual(['192.0.2.10 (wlan0)', '198.51.100.7 (en0)']);
  });
});
