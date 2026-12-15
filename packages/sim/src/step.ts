// Building the starting state and advancing it one tick.

import { CATALOGUE } from './catalogue.ts';
import type { SimConfig } from './config.ts';
import { hashValue } from './hash.ts';
import { mulDiv } from './int.ts';
import { emit, physicsStep, typeOf } from './physics.ts';
import { seedRng } from './rng.ts';
import { SCENARIOS } from './scenario.ts';
import type { Command, ModuleState, SimEvent, SimState } from './types.ts';

export function createState(config: SimConfig): SimState {
  const scenario = SCENARIOS[config.scenario];
  if (!scenario) throw new Error(`unknown scenario "${config.scenario}"`);
  if (config.tickSimSeconds % config.physicsStepSeconds !== 0) {
    throw new Error('tickSimSeconds must be a multiple of physicsStepSeconds');
  }

  const modules: ModuleState[] = scenario.modules.map((sm, id) => {
    const type = CATALOGUE[sm.type];
    if (!type) throw new Error(`scenario "${scenario.name}": unknown module type "${sm.type}"`);
    return {
      id,
      type: sm.type,
      name: sm.name,
      x: sm.x,
      y: sm.y,
      failed: false,
      overheated: false,
      brownout: false,
      powered: true,
      elecJ: mulDiv(type.elecCapacityJ, sm.chargePpm, 1_000_000),
      thermalJ: mulDiv(type.heatCapacityJPerK, config.initialTempMilliK, 1000),
      generatedJ: 0,
      consumedJ: 0,
      radiatedJ: 0,
    };
  });

  const links = scenario.links.map((sl, id) => {
    for (const end of [sl.a, sl.b, sl.pumpModule]) {
      if (end !== -1 && (end < 0 || end >= modules.length)) {
        throw new Error(`scenario "${scenario.name}": link ${id} refers to a module that does not exist`);
      }
    }
    return {
      id,
      a: sl.a,
      b: sl.b,
      powerMaxW: sl.powerMaxW,
      passiveWPerK: sl.passiveWPerK,
      coolantWPerK: sl.coolantWPerK,
      pumpModuleId: sl.pumpModule,
      powerFlowJ: 0,
      heatFlowJ: 0,
    };
  });

  const state: SimState = {
    config: { ...config },
    contentHash: hashValue({ catalogue: CATALOGUE, scenario }),
    tick: 0,
    simSeconds: 0,
    rng: seedRng(config.seed),
    eventCount: 0,
    modules,
    links,
    ledger: { initialJ: 0, solarInJ: 0, radiatedOutJ: 0 },
  };
  state.ledger.initialJ = totalEnergyJ(state);
  return state;
}

export function totalEnergyJ(state: SimState): number {
  let total = 0;
  for (const m of state.modules) total += m.elecJ + m.thermalJ;
  return total;
}

function apply(state: SimState, cmd: Command, events: SimEvent[]): void {
  const m = Number.isInteger(cmd.moduleId) ? state.modules[cmd.moduleId] : undefined;
  if (!m) {
    emit(state, events, -1, 'rejected', `command "${cmd.kind}" names module ${cmd.moduleId}, which does not exist`);
    return;
  }
  switch (cmd.kind) {
    case 'fail':
      if (m.failed) return;
      m.failed = true;
      m.powered = false;
      m.brownout = false;
      emit(state, events, m.id, 'failed', `${typeOf(m).name} failed by command`);
      return;
    case 'repair':
      if (!m.failed) return;
      m.failed = false;
      emit(state, events, m.id, 'repaired', `${typeOf(m).name} repaired by command`);
      return;
    default:
      emit(state, events, m.id, 'rejected', `unknown command "${String((cmd as Command).kind)}"`);
  }
}

/**
 * Advances the state by one tick, in place. `commands` are applied first, in
 * the order given. Returns the events raised during the tick.
 */
export function step(state: SimState, commands: readonly Command[] = []): SimEvent[] {
  const events: SimEvent[] = [];
  for (const m of state.modules) {
    m.generatedJ = 0;
    m.consumedJ = 0;
    m.radiatedJ = 0;
  }
  for (const l of state.links) {
    l.powerFlowJ = 0;
    l.heatFlowJ = 0;
  }
  for (const cmd of commands) apply(state, cmd, events);

  const dt = state.config.physicsStepSeconds;
  const subSteps = state.config.tickSimSeconds / dt;
  for (let i = 0; i < subSteps; i++) physicsStep(state, dt, events);
  state.tick += 1;
  return events;
}

export function hashState(state: SimState): string {
  return hashValue(state);
}

export interface EnergyAudit {
  totalJ: number;
  expectedJ: number;
  /** Must always be exactly 0. */
  differenceJ: number;
}

/** Conservation check: what is there must equal what started plus what came in minus what left. */
export function energyAudit(state: SimState): EnergyAudit {
  const totalJ = totalEnergyJ(state);
  const expectedJ = state.ledger.initialJ + state.ledger.solarInJ - state.ledger.radiatedOutJ;
  return { totalJ, expectedJ, differenceJ: totalJ - expectedJ };
}
