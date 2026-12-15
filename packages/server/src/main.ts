// Authoritative server: reads config.json, runs the simulation at a fixed
// pace, and broadcasts a snapshot to every connected viewer after each tick.
// The wall clock is used here only to decide WHEN to run a tick; it never
// reaches the simulation.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  createState,
  energyAudit,
  hashState,
  parseConfig,
  step,
  type Command,
  type Config,
  type SimEvent,
} from '../../sim/src/index.ts';
import type { ClientMessage, HelloMessage, SnapshotMessage } from './protocol.ts';

const defaultConfigPath = fileURLToPath(new URL('../../../config.json', import.meta.url));
const configPath = resolve(process.argv[2] ?? process.env.STATION_SIM_CONFIG ?? defaultConfigPath);

function loadConfig(path: string): Config {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`cannot read config file ${path}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${path} is not valid JSON: ${(err as Error).message}`);
  }
  return parseConfig(raw);
}

let config: Config;
try {
  config = loadConfig(configPath);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const state = createState(config.sim);
const pending: Command[] = [];
/** Every command ever applied, with the tick it ran on: the input half of a replay. */
const commandLog: { tick: number; command: Command }[] = [];
const eventLog: SimEvent[] = [];
let hash = hashState(state);
let hashTick = state.tick;
let maxTickMicros = 0;
let totalTickMicros = 0;

const wss = new WebSocketServer({ host: '127.0.0.1', port: config.server.port });

function isCommand(v: unknown): v is Command {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  return (c.kind === 'fail' || c.kind === 'repair') && Number.isInteger(c.moduleId);
}

wss.on('connection', (socket: WebSocket) => {
  const hello: HelloMessage = { type: 'hello', config, events: eventLog };
  socket.send(JSON.stringify(hello));
  socket.on('message', (data) => {
    let msg: unknown;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return; // not JSON: ignore
    }
    const m = msg as Partial<ClientMessage>;
    if (m.type === 'command' && isCommand(m.command)) {
      pending.push({ kind: m.command.kind, moduleId: m.command.moduleId });
    }
  });
  socket.on('error', () => socket.terminate());
});

wss.on('error', (err) => {
  console.error(`server error: ${err.message}`);
  process.exit(1);
});

function runTick(): void {
  const commands = pending.splice(0, pending.length);
  for (const command of commands) commandLog.push({ tick: state.tick, command });

  const started = process.hrtime.bigint();
  const events = step(state, commands);
  const micros = Number((process.hrtime.bigint() - started) / 1000n);
  maxTickMicros = Math.max(maxTickMicros, micros);
  totalTickMicros += micros;

  eventLog.push(...events);
  if (eventLog.length > config.server.eventLogLimit) {
    eventLog.splice(0, eventLog.length - config.server.eventLogLimit);
  }
  if (state.tick % config.server.hashEveryTicks === 0) {
    hash = hashState(state);
    hashTick = state.tick;
  }

  if (wss.clients.size === 0) return;
  const snapshot: SnapshotMessage = {
    type: 'snapshot',
    state,
    hash,
    hashTick,
    audit: energyAudit(state),
    events,
    perf: {
      lastTickMicros: micros,
      maxTickMicros,
      avgTickMicros: Math.round(totalTickMicros / state.tick),
    },
  };
  const text = JSON.stringify(snapshot);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(text);
  }
}

const tickMs = 1000 / config.server.ticksPerSecond;
let nextAt = performance.now() + tickMs;

function loop(): void {
  let ran = 0;
  while (performance.now() >= nextAt && ran < config.server.maxCatchUpTicks) {
    runTick();
    nextAt += tickMs;
    ran += 1;
  }
  if (performance.now() >= nextAt) nextAt = performance.now() + tickMs; // too far behind: drop the backlog
  setTimeout(loop, Math.max(0, nextAt - performance.now()));
}

wss.on('listening', () => {
  const s = config.sim;
  console.log(`Station Sim server on ws://127.0.0.1:${config.server.port}`);
  console.log(`  config   ${configPath}`);
  console.log(`  scenario ${s.scenario}, seed ${s.seed}, ${state.modules.length} modules, ${state.links.length} links`);
  console.log(
    `  pace     ${config.server.ticksPerSecond} ticks/s x ${s.tickSimSeconds} sim-seconds per tick ` +
      `(${s.tickSimSeconds / s.physicsStepSeconds} physics steps of ${s.physicsStepSeconds} s)`,
  );
  loop();
});

function shutdown(): void {
  const audit = energyAudit(state);
  console.log(
    `stopped at tick ${state.tick}: hash ${hashState(state)}, ${commandLog.length} commands, ` +
      `conservation difference ${audit.differenceJ} J`,
  );
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
