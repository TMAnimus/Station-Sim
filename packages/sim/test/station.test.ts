import { describe, expect, it } from 'vitest';
import {
  chargePpm,
  createState,
  energyAudit,
  hashState,
  step,
  tempMilliK,
  type Command,
  type SimEvent,
  type SimState,
} from '../src/index.ts';
import { BATTERY, CORE, HABITAT, LAB, RADIATOR, simConfig, SOLAR } from './helpers.ts';

function run(state: SimState, ticks: number, script: Record<number, Command[]> = {}): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...step(state, script[state.tick] ?? []));
  return events;
}

function assertSane(state: SimState): void {
  for (const m of state.modules) {
    for (const v of [m.elecJ, m.thermalJ, m.generatedJ, m.consumedJ, m.radiatedJ]) {
      expect(Number.isSafeInteger(v) && v >= 0).toBe(true);
    }
  }
  expect(energyAudit(state).differenceJ).toBe(0);
}

const celsius = (state: SimState, id: number): number => (tempMilliK(state.modules[id]) - 273_150) / 1000;

describe('determinism', () => {
  const script: Record<number, Command[]> = {
    50: [{ kind: 'fail', moduleId: RADIATOR }],
    400: [{ kind: 'repair', moduleId: RADIATOR }],
    600: [{ kind: 'fail', moduleId: SOLAR }, { kind: 'fail', moduleId: 99 }],
    900: [{ kind: 'repair', moduleId: SOLAR }],
  };

  it('gives the same hash for the same seed and commands', () => {
    const a = createState(simConfig());
    const b = createState(simConfig());
    const eventsA = run(a, 1200, script);
    const eventsB = run(b, 1200, script);
    expect(hashState(a)).toBe(hashState(b));
    expect(eventsA).toEqual(eventsB);
    expect(eventsA.length).toBeGreaterThan(0);
  });

  it('gives a different hash when one command changes', () => {
    const a = createState(simConfig());
    const b = createState(simConfig());
    run(a, 1200, script);
    run(b, 1200, { ...script, 400: [] });
    expect(hashState(a)).not.toBe(hashState(b));
  });

  it('gives a different hash for a different seed', () => {
    expect(hashState(createState(simConfig({ seed: 1 })))).not.toBe(hashState(createState(simConfig({ seed: 2 }))));
  });
});

describe('conservation', () => {
  it('accounts for every joule over 20,000 ticks of failures and repairs', () => {
    const state = createState(simConfig());
    const script: Record<number, Command[]> = {};
    // Fail and repair each module in turn, overlapping, for the whole run.
    for (let t = 100, i = 0; t < 20_000; t += 170, i++) {
      const moduleId = i % state.modules.length;
      (script[t] ??= []).push({ kind: 'fail', moduleId });
      (script[t + 260] ??= []).push({ kind: 'repair', moduleId });
    }
    for (let i = 0; i < 200; i++) {
      run(state, 100, script);
      assertSane(state);
    }
    expect(state.tick).toBe(20_000);
    expect(state.ledger.solarInJ).toBeGreaterThan(0);
    expect(state.ledger.radiatedOutJ).toBeGreaterThan(0);
  });
});

describe('time per tick', () => {
  it('does not change the physics: 1 tick of 600 s equals 10 ticks of 60 s', () => {
    const coarse = createState(simConfig({ tickSimSeconds: 600, physicsStepSeconds: 60 }));
    const fine = createState(simConfig({ tickSimSeconds: 60, physicsStepSeconds: 60 }));
    run(coarse, 300);
    run(fine, 3000);
    expect(fine.simSeconds).toBe(coarse.simSeconds);
    expect(fine.ledger).toEqual(coarse.ledger);
    for (const m of coarse.modules) {
      expect(fine.modules[m.id].elecJ).toBe(m.elecJ);
      expect(fine.modules[m.id].thermalJ).toBe(m.thermalJ);
    }
  });

  it('advances the clock by tickSimSeconds per tick', () => {
    const state = createState(simConfig({ tickSimSeconds: 120, physicsStepSeconds: 60 }));
    run(state, 5);
    expect(state.simSeconds).toBe(600);
  });
});

describe('starter station', () => {
  it('settles into a healthy steady state', () => {
    const state = createState(simConfig());
    const events = run(state, 2000); // about two simulated weeks
    expect(events).toEqual([]);
    for (const m of state.modules) {
      expect(m.failed || m.overheated || m.brownout).toBe(false);
    }
    for (const id of [CORE, HABITAT, LAB]) {
      expect(celsius(state, id)).toBeGreaterThan(5);
      expect(celsius(state, id)).toBeLessThan(35);
    }
    // Heat runs downhill from the lab to the radiator.
    expect(celsius(state, LAB)).toBeGreaterThan(celsius(state, HABITAT));
    expect(celsius(state, HABITAT)).toBeGreaterThan(celsius(state, CORE));
    expect(celsius(state, CORE)).toBeGreaterThan(celsius(state, RADIATOR));
    // The array out-produces the loads, so the battery ends up nearly full.
    expect(chargePpm(state.modules[BATTERY])).toBeGreaterThan(900_000);
  });

  it('overheats in a cascade when the radiator fails, and recovers after repair', () => {
    const state = createState(simConfig());
    run(state, 500);
    const before = [CORE, HABITAT, LAB].map((id) => tempMilliK(state.modules[id]));

    const events = run(state, 400, { 500: [{ kind: 'fail', moduleId: RADIATOR }] });
    const after = [CORE, HABITAT, LAB].map((id) => tempMilliK(state.modules[id]));
    for (let i = 0; i < 3; i++) expect(after[i]).toBeGreaterThan(before[i] + 10_000);

    const overheats = events.filter((e) => e.kind === 'overheat').map((e) => e.moduleId);
    expect(overheats).toContain(LAB);
    // The lab carries the biggest load, so it goes first.
    expect(overheats[0]).toBe(LAB);
    expect(events[0]).toMatchObject({ kind: 'failed', moduleId: RADIATOR, tick: 500 });

    const recovery = run(state, 600, { 900: [{ kind: 'repair', moduleId: RADIATOR }] });
    expect(recovery.some((e) => e.kind === 'cooled' && e.moduleId === LAB)).toBe(true);
    for (const m of state.modules) expect(m.overheated).toBe(false);
    assertSane(state);
  });

  it('browns out when the array fails, and comes back after repair', () => {
    const state = createState(simConfig());
    run(state, 200);
    const events = run(state, 1500, { 200: [{ kind: 'fail', moduleId: SOLAR }] });
    const brownouts = events.filter((e) => e.kind === 'brownout').map((e) => e.moduleId);
    // Each loaded module browns out exactly once (no flicker), biggest load first.
    expect(brownouts).toEqual([LAB, HABITAT, CORE, RADIATOR]);
    expect(events.some((e) => e.kind === 'power-restored')).toBe(false);
    expect(chargePpm(state.modules[BATTERY])).toBeLessThan(100_000);

    const recovery = run(state, 1500, { 1700: [{ kind: 'repair', moduleId: SOLAR }] });
    expect(recovery.some((e) => e.kind === 'power-restored')).toBe(true);
    for (const m of state.modules) expect(m.brownout).toBe(false);
    assertSane(state);
  });

  it('reports a command for a module that does not exist instead of crashing', () => {
    const state = createState(simConfig());
    const events = step(state, [{ kind: 'fail', moduleId: 42 }]);
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('rejected');
  });
});
