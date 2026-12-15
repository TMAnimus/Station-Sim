// Messages between the server and the browser. Shared by both sides.

import type { Command, Config, EnergyAudit, SimEvent, SimState } from '../../sim/src/index.ts';

export interface HelloMessage {
  type: 'hello';
  config: Config;
  /** Recent events, oldest first. */
  events: SimEvent[];
}

export interface SnapshotMessage {
  type: 'snapshot';
  state: SimState;
  /** Most recent state hash and the tick it was taken at. */
  hash: string;
  hashTick: number;
  audit: EnergyAudit;
  /** Events raised during this tick. */
  events: SimEvent[];
  perf: {
    /** Time spent in the simulation for this tick, in microseconds. */
    lastTickMicros: number;
    maxTickMicros: number;
    avgTickMicros: number;
  };
}

export type ServerMessage = HelloMessage | SnapshotMessage;

export interface CommandMessage {
  type: 'command';
  command: Command;
}

export type ClientMessage = CommandMessage;
