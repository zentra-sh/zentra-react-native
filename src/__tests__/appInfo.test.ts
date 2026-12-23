/**
 * App metadata auto-detection.
 *
 * Developers shouldn't have to retype appName/appVersion into SDK config when
 * app.json already declares them — and worse, a hand-typed version goes stale
 * the moment someone bumps app.json without touching the SDK call.
 *
 * The rule these tests pin: explicit config ALWAYS wins over anything detected.
 */

describe('detectAppInfo', () => {
  const MODULE = 'expo-constants';

  beforeEach(() => {
    jest.resetModules();
  });

  it('reads name, version, build and bundle id from expoConfig', async () => {
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          expoConfig: {
            name: 'Probe',
            version: '2.4.1',
            android: { package: 'com.acme.probe', versionCode: 42 },
            ios: { bundleIdentifier: 'com.acme.probe', buildNumber: '42' },
          },
        },
      }),
      { virtual: true }
    );
    const { detectAppInfo } = require('../core/ContextBuilder');
    const info = detectAppInfo();

    expect(info.name).toBe('Probe');
    expect(info.version).toBe('2.4.1');
    expect(info.build).toBe('42'); // normalised to string
    expect(info.namespace).toBe('com.acme.probe');
  });

  it('prefers the native build values over app.json when present', async () => {
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          expoConfig: { name: 'Probe', version: '1.0.0' },
          // What actually shipped beats what app.json claims.
          nativeAppVersion: '3.0.0',
          nativeBuildVersion: 77,
        },
      }),
      { virtual: true }
    );
    const { detectAppInfo } = require('../core/ContextBuilder');
    const info = detectAppInfo();

    expect(info.version).toBe('3.0.0');
    expect(info.build).toBe('77');
  });

  it('returns empty (never throws) in a bare RN app with no expo-constants', async () => {
    jest.doMock(
      MODULE,
      () => {
        throw new Error('Cannot find module');
      },
      { virtual: true }
    );
    const { detectAppInfo } = require('../core/ContextBuilder');
    expect(detectAppInfo()).toEqual({});
  });

  it('explicit config beats detection — the developer means what they pass', async () => {
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          expoConfig: { name: 'FromAppJson', version: '9.9.9' },
        },
      }),
      { virtual: true }
    );
    const { ContextBuilder } = require('../core/ContextBuilder');
    const idStore = { installId: 'i', firstSeenAt: 't' };
    const ctx = new ContextBuilder(idStore, {
      appName: 'Explicit',
      appVersion: '1.2.3',
    }).build();

    expect(ctx.app.name).toBe('Explicit');
    expect(ctx.app.version).toBe('1.2.3');
  });

  it('fills only the gaps when config is partial', async () => {
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          expoConfig: {
            name: 'FromAppJson',
            version: '9.9.9',
            android: { package: 'com.acme.detected' },
          },
        },
      }),
      { virtual: true }
    );
    const { ContextBuilder } = require('../core/ContextBuilder');
    const idStore = { installId: 'i', firstSeenAt: 't' };
    const ctx = new ContextBuilder(idStore, { appName: 'Explicit' }).build();

    expect(ctx.app.name).toBe('Explicit'); // config wins
    expect(ctx.app.version).toBe('9.9.9'); // detected fills the gap
  });
});
