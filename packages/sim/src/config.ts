// Shape and validation of config.json. The "sim" section is copied into the
// simulation state, so it is covered by the state hash and by replays. The
// "server" and "client" sections never reach the simulation.

import { SCENARIOS } from './scenario.ts';

export interface SimConfig {
  /** Seed for the simulation's only random generator. */
  seed: number;
  /** Name of the starting layout (see scenario.ts). */
  scenario: string;
  /** Simulated seconds covered by one tick. Must be a multiple of physicsStepSeconds. */
  tickSimSeconds: number;
  /** Simulated seconds per physics sub-step. The networks are solved once per sub-step. */
  physicsStepSeconds: number;
  /** Length of one orbit in simulated seconds. */
  orbitPeriodSeconds: number;
  /** Seconds of each orbit spent in the planet's shadow (at the end of the orbit). */
  eclipseSeconds: number;
  /** Starting temperature of every module, in millikelvin. */
  initialTempMilliK: number;
  /** An overheated module restarts once it is this far below its limit (millikelvin). */
  overheatRestartMarginMilliK: number;
  /** A browned-out module restarts once its charge is back to this level (parts per million of capacity). */
  brownoutRestartChargePpm: number;
  /** Times the power links are swept forward and backward in each physics sub-step. */
  powerRelaxPasses: number;
}

export interface ServerConfig {
  /** Port for the WebSocket server (this computer only). */
  port: number;
  /** Real-time pace: ticks run per real second. */
  ticksPerSecond: number;
  /** A state hash is computed and broadcast every this many ticks. */
  hashEveryTicks: number;
  /** If the server falls behind, it runs at most this many ticks in one go, then drops the backlog. */
  maxCatchUpTicks: number;
  /** Events kept in memory for newly connected viewers. */
  eventLogLimit: number;
}

export interface ClientConfig {
  /** Port for the browser debug view's dev server. */
  port: number;
}

export interface Config {
  sim: SimConfig;
  server: ServerConfig;
  client: ClientConfig;
}

type Bounds = Record<string, [min: number, max: number]>;

const SIM_INTS: Bounds = {
  seed: [0, 0xffffffff],
  tickSimSeconds: [1, 86_400],
  physicsStepSeconds: [1, 600],
  orbitPeriodSeconds: [60, 1_000_000],
  eclipseSeconds: [0, 1_000_000],
  initialTempMilliK: [100_000, 400_000],
  overheatRestartMarginMilliK: [0, 100_000],
  brownoutRestartChargePpm: [0, 1_000_000],
  powerRelaxPasses: [1, 64],
};

const SERVER_INTS: Bounds = {
  port: [1, 65_535],
  ticksPerSecond: [1, 1_000],
  hashEveryTicks: [1, 1_000_000],
  maxCatchUpTicks: [1, 1_000],
  eventLogLimit: [1, 100_000],
};

const CLIENT_INTS: Bounds = {
  port: [1, 65_535],
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readSection(
  raw: Record<string, unknown>,
  name: string,
  ints: Bounds,
  strings: string[],
  errors: string[],
): Record<string, unknown> {
  const section = raw[name];
  const out: Record<string, unknown> = {};
  if (!isRecord(section)) {
    errors.push(`"${name}" must be an object`);
    return out;
  }
  for (const [key, [min, max]] of Object.entries(ints)) {
    const v = section[key];
    if (typeof v !== 'number' || !Number.isInteger(v)) {
      errors.push(`${name}.${key} must be a whole number`);
    } else if (v < min || v > max) {
      errors.push(`${name}.${key} must be between ${min} and ${max} (got ${v})`);
    } else {
      out[key] = v;
    }
  }
  for (const key of strings) {
    const v = section[key];
    if (typeof v !== 'string' || v.length === 0) errors.push(`${name}.${key} must be a non-empty string`);
    else out[key] = v;
  }
  for (const key of Object.keys(section)) {
    if (!(key in ints) && !strings.includes(key)) errors.push(`${name}.${key} is not a known setting`);
  }
  return out;
}

/** Validates parsed JSON and returns a typed config. Throws one error listing every problem. */
export function parseConfig(raw: unknown): Config {
  if (!isRecord(raw)) throw new Error('config: the file must contain a JSON object');
  const errors: string[] = [];
  for (const key of Object.keys(raw)) {
    if (key !== 'sim' && key !== 'server' && key !== 'client') errors.push(`"${key}" is not a known section`);
  }
  const sim = readSection(raw, 'sim', SIM_INTS, ['scenario'], errors) as unknown as SimConfig;
  const server = readSection(raw, 'server', SERVER_INTS, [], errors) as unknown as ServerConfig;
  const client = readSection(raw, 'client', CLIENT_INTS, [], errors) as unknown as ClientConfig;

  if (errors.length === 0) {
    if (sim.tickSimSeconds % sim.physicsStepSeconds !== 0) {
      errors.push(
        `sim.tickSimSeconds (${sim.tickSimSeconds}) must be a multiple of sim.physicsStepSeconds (${sim.physicsStepSeconds})`,
      );
    }
    if (sim.eclipseSeconds >= sim.orbitPeriodSeconds) {
      errors.push('sim.eclipseSeconds must be less than sim.orbitPeriodSeconds');
    }
    if (!(sim.scenario in SCENARIOS)) {
      errors.push(`sim.scenario "${sim.scenario}" is unknown (available: ${Object.keys(SCENARIOS).join(', ')})`);
    }
  }
  if (errors.length > 0) throw new Error('config: ' + errors.join('; '));
  return { sim, server, client };
}
