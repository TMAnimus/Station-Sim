import { describe, expect, it } from 'vitest';
import {
  canonical,
  hashValue,
  mulDiv,
  nextInt,
  nextU32,
  parseConfig,
  seedRng,
  sunlitSeconds,
} from '../src/index.ts';
import { loadConfig, rawConfig } from './helpers.ts';

describe('mulDiv', () => {
  it('is exact when the product exceeds 2^53', () => {
    expect(mulDiv(360_000_000, 360_000_000, 720_000_000)).toBe(180_000_000);
    expect(mulDiv(9_007_199_254_740_991, 3, 3)).toBe(9_007_199_254_740_991);
  });
  it('truncates toward zero and never returns -0', () => {
    expect(mulDiv(7, 1, 2)).toBe(3);
    expect(mulDiv(-7, 1, 2)).toBe(-3);
    expect(Object.is(mulDiv(-1, 1, 2), 0)).toBe(true);
  });
});

describe('seeded generator', () => {
  it('gives the same stream for the same seed', () => {
    const a = seedRng(42);
    const b = seedRng(42);
    for (let i = 0; i < 1000; i++) expect(nextU32(a)).toBe(nextU32(b));
  });
  it('gives a different stream for a different seed', () => {
    const a = seedRng(1);
    const b = seedRng(2);
    const same = Array.from({ length: 20 }, () => nextU32(a) === nextU32(b)).filter(Boolean).length;
    expect(same).toBeLessThan(3);
  });
  it('keeps its state as unsigned 32-bit integers and stays in range', () => {
    const s = seedRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = nextInt(s, 10);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(10);
    }
    for (const w of s) expect(Number.isInteger(w) && w >= 0 && w <= 0xffffffff).toBe(true);
  });
});

describe('hashing', () => {
  it('ignores key order', () => {
    expect(hashValue({ a: 1, b: [2, 3] })).toBe(hashValue({ b: [2, 3], a: 1 }));
  });
  it('changes when a value changes', () => {
    expect(hashValue({ a: 1 })).not.toBe(hashValue({ a: 2 }));
  });
  it('refuses fractional numbers', () => {
    expect(() => canonical({ a: 0.5 })).toThrow(/safe integer/);
  });
});

describe('orbit', () => {
  const P = 5520;
  const E = 2100;
  it('counts sunlight within a step', () => {
    expect(sunlitSeconds(0, 60, P, E)).toBe(60);
    expect(sunlitSeconds(3400, 60, P, E)).toBe(20); // sunset at 3420
    expect(sunlitSeconds(4000, 60, P, E)).toBe(0);
    expect(sunlitSeconds(5500, 60, P, E)).toBe(40); // sunrise at 5520
  });
  it('adds up to the sunlit part of each orbit', () => {
    let total = 0;
    for (let t = 0; t < 3 * P; t += 60) total += sunlitSeconds(t, 60, P, E);
    expect(total).toBe(3 * (P - E));
    expect(sunlitSeconds(0, 3 * P, P, E)).toBe(3 * (P - E));
  });
});

describe('config', () => {
  it('accepts the config.json in the repository', () => {
    const cfg = loadConfig();
    expect(cfg.sim.tickSimSeconds % cfg.sim.physicsStepSeconds).toBe(0);
  });
  it('rejects a tick that is not a multiple of the physics step', () => {
    const raw = rawConfig();
    raw.sim.tickSimSeconds = 90;
    expect(() => parseConfig(raw)).toThrow(/multiple of sim.physicsStepSeconds/);
  });
  it('reports every problem at once, including unknown and fractional settings', () => {
    const raw = rawConfig();
    raw.sim.tickSimSeconds = 0.5;
    raw.sim.tickSeconds = 600;
    raw.server.ticksPerSecond = 0;
    delete raw.client.port;
    let message = '';
    try {
      parseConfig(raw);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/sim.tickSimSeconds must be a whole number/);
    expect(message).toMatch(/sim.tickSeconds is not a known setting/);
    expect(message).toMatch(/server.ticksPerSecond must be between/);
    expect(message).toMatch(/client.port must be a whole number/);
  });
  it('rejects an unknown scenario', () => {
    const raw = rawConfig();
    raw.sim.scenario = 'nowhere';
    expect(() => parseConfig(raw)).toThrow(/scenario "nowhere" is unknown/);
  });
});
