import { describe, expect, it } from 'vitest';
import { browserEnv, detectPlatform } from './env';
import { PLATFORMS, USER_AGENTS } from './testing/fakes';

describe('detectPlatform', () => {
  it('recognises desktop and Android Chromium and trusts their recognition', () => {
    expect(PLATFORMS.desktopChrome).toMatchObject({
      engine: 'chromium',
      ios: false,
      android: false,
      trustedRecognition: true,
    });
    expect(PLATFORMS.edge).toMatchObject({ engine: 'chromium', trustedRecognition: true });
    expect(PLATFORMS.androidChrome).toMatchObject({
      engine: 'chromium',
      android: true,
      trustedRecognition: true,
    });
  });

  it('does not trust Chromium builds that have no recognition service', () => {
    expect(PLATFORMS.brave).toMatchObject({ engine: 'chromium', trustedRecognition: false });
    expect(PLATFORMS.opera.trustedRecognition).toBe(false);
    expect(PLATFORMS.androidWebView.trustedRecognition).toBe(false);
  });

  it('treats every iOS browser as WebKit with untrusted recognition', () => {
    for (const platform of [
      PLATFORMS.iosSafari,
      PLATFORMS.iosChrome,
      PLATFORMS.iosStandalone,
      PLATFORMS.iPadDesktopMode,
    ]) {
      expect(platform).toMatchObject({ ios: true, engine: 'webkit', trustedRecognition: false });
    }
    expect(PLATFORMS.iosStandalone.standalone).toBe(true);
    expect(PLATFORMS.iosSafari.standalone).toBe(false);
  });

  it('tells a Mac from an iPad that reports a desktop user agent', () => {
    expect(PLATFORMS.desktopSafari).toMatchObject({
      ios: false,
      engine: 'webkit',
      trustedRecognition: false,
    });
    expect(PLATFORMS.iPadDesktopMode.ios).toBe(true);
  });

  it('recognises Firefox', () => {
    expect(PLATFORMS.firefox).toMatchObject({ engine: 'gecko', trustedRecognition: false });
  });

  it('uses client-hint brands when the user agent is reduced', () => {
    expect(
      detectPlatform({ userAgent: 'Mozilla/5.0', brands: ['Not A;Brand', 'Chromium'] }).engine,
    ).toBe('chromium');
    expect(detectPlatform({ userAgent: '' }).engine).toBe('unknown');
  });

  it('keeps the user-agent table honest', () => {
    expect(USER_AGENTS.iosChrome).toContain('CriOS');
    expect(detectPlatform({ userAgent: USER_AGENTS.iosChrome }).engine).toBe('webkit');
  });
});

describe('browserEnv', () => {
  it('reports missing speech APIs as undefined instead of throwing', () => {
    const env = browserEnv();
    // happy-dom has no speech synthesis, recorder, audio context or recognition.
    expect(env.synth).toBeUndefined();
    expect(env.createUtterance).toBeUndefined();
    expect(env.Recorder).toBeUndefined();
    expect(env.createAudioContext).toBeUndefined();
    expect(env.createRecognition).toBeUndefined();
    expect(env.getUserMedia).toBeUndefined();
    expect(typeof env.createAudio).toBe('function');
    expect(env.online()).toBe(true);
    expect(typeof env.now()).toBe('number');
  });

  it('runs a gesture listener once, on the first tap', () => {
    const env = browserEnv();
    let taps = 0;
    env.onNextGesture?.(() => {
      taps += 1;
    });
    window.dispatchEvent(new Event('click'));
    window.dispatchEvent(new Event('click'));
    expect(taps).toBe(1);
  });

  it('lets a gesture listener be removed before it fires', () => {
    const env = browserEnv();
    let taps = 0;
    const off = env.onNextGesture?.(() => {
      taps += 1;
    });
    off?.();
    window.dispatchEvent(new Event('keydown'));
    expect(taps).toBe(0);
  });
});
