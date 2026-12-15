import type { SimConfig } from './config.ts';
import type { RngState } from './rng.ts';

export interface ModuleState {
  /** Equal to the module's index in SimState.modules. */
  id: number;
  type: string;
  name: string;
  x: number;
  y: number;
  /** Broken: equipment is off and the module is electrically isolated until repaired. */
  failed: boolean;
  /** Above its temperature limit: equipment is off until it cools. */
  overheated: boolean;
  /** Too little electrical energy to run its load. */
  brownout: boolean;
  /** Equipment ran during the most recent physics sub-step. */
  powered: boolean;
  /** Electrical energy held, in joules. */
  elecJ: number;
  /** Heat held, in joules. Temperature is derived from this and the heat capacity. */
  thermalJ: number;
  /** Totals for the tick just run, for display. */
  generatedJ: number;
  consumedJ: number;
  radiatedJ: number;
}

export interface LinkState {
  id: number;
  a: number;
  b: number;
  powerMaxW: number;
  passiveWPerK: number;
  coolantWPerK: number;
  /** Module whose pump drives this link's coolant, or -1. */
  pumpModuleId: number;
  /** Net energy moved from a to b in the tick just run (negative = b to a). */
  powerFlowJ: number;
  heatFlowJ: number;
}

export interface Ledger {
  /** Total energy in the station when the run started. */
  initialJ: number;
  /** Energy that has entered from sunlight. */
  solarInJ: number;
  /** Energy that has left as radiated heat. */
  radiatedOutJ: number;
}

export interface SimState {
  config: SimConfig;
  /** Hash of the module catalogue and scenario this state was built from. */
  contentHash: string;
  tick: number;
  simSeconds: number;
  rng: RngState;
  eventCount: number;
  modules: ModuleState[];
  links: LinkState[];
  ledger: Ledger;
}

export type CommandKind = 'fail' | 'repair';

/** The only way anything outside the simulation changes the world. */
export interface Command {
  kind: CommandKind;
  moduleId: number;
}

export type EventKind =
  | 'failed'
  | 'repaired'
  | 'overheat'
  | 'cooled'
  | 'brownout'
  | 'power-restored'
  | 'rejected';

export interface SimEvent {
  id: number;
  tick: number;
  simSeconds: number;
  /** -1 when the event is not about one module. */
  moduleId: number;
  kind: EventKind;
  detail: string;
}
