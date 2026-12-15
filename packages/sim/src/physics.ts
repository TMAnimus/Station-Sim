// One physics sub-step: generation, power flow, consumption, heat flow,
// radiation, thermal protection.
//
// Both networks use the same idea. Every module holds an integer amount
// (joules) and has a capacity; amount / capacity is its "potential" (charge
// level for power, temperature for heat). Each link moves energy from the
// higher potential to the lower one, never past the point where the two would
// be equal, so the solver is stable at any step length. Because every transfer
// subtracts a whole number from one module and adds the same number to
// another, energy is conserved exactly.
//
// Order is fixed: modules by id, links by id forward then backward.

import { CATALOGUE, type ModuleType } from './catalogue.ts';
import { mulDiv } from './int.ts';
import { sunlitSeconds } from './orbit.ts';
import type { EventKind, LinkState, ModuleState, SimEvent, SimState } from './types.ts';

const PPM = 1_000_000;

export function typeOf(m: ModuleState): ModuleType {
  const t = CATALOGUE[m.type];
  if (!t) throw new Error(`unknown module type "${m.type}"`);
  return t;
}

export function tempMilliK(m: ModuleState): number {
  return mulDiv(m.thermalJ, 1000, typeOf(m).heatCapacityJPerK);
}

export function chargePpm(m: ModuleState): number {
  const cap = typeOf(m).elecCapacityJ;
  return cap === 0 ? 0 : mulDiv(m.elecJ, PPM, cap);
}

export function emit(
  state: SimState,
  events: SimEvent[],
  moduleId: number,
  kind: EventKind,
  detail: string,
): void {
  events.push({
    id: state.eventCount,
    tick: state.tick,
    simSeconds: state.simSeconds,
    moduleId,
    kind,
    detail,
  });
  state.eventCount += 1;
}

function fmtK(milliK: number): string {
  const tenths = Math.trunc(milliK / 100);
  return `${Math.trunc(tenths / 10)}.${Math.abs(tenths % 10)} K`;
}

/**
 * Adds this step's generation to each generator's store. The store may go
 * over capacity here; curtail() trims what the network could not take.
 * Returns the amount offered per module.
 */
function generate(state: SimState, dt: number): number[] {
  const cfg = state.config;
  const offered: number[] = new Array(state.modules.length).fill(0);
  const sunlit = sunlitSeconds(state.simSeconds, dt, cfg.orbitPeriodSeconds, cfg.eclipseSeconds);
  if (sunlit === 0) return offered;
  for (const m of state.modules) {
    const type = typeOf(m);
    if (type.generationW === 0 || m.failed || m.overheated) continue;
    offered[m.id] = type.generationW * sunlit;
    m.elecJ += offered[m.id];
  }
  return offered;
}

/** Discards generation that found no room, and books only what was kept. */
function curtail(state: SimState, offered: number[]): void {
  for (const m of state.modules) {
    if (offered[m.id] === 0) continue;
    const excess = Math.max(0, m.elecJ - typeOf(m).elecCapacityJ);
    m.elecJ -= excess;
    const kept = offered[m.id] - excess;
    m.generatedJ += kept;
    state.ledger.solarInJ += kept;
  }
}

/** Moves electrical energy across one link toward equal charge levels. */
function powerFlow(state: SimState, link: LinkState, budgetJ: number, usedJ: number): number {
  const a = state.modules[link.a];
  const b = state.modules[link.b];
  if (a.failed || b.failed) return 0;
  const ca = typeOf(a).elecCapacityJ;
  const cb = typeOf(b).elecCapacityJ;
  if (ca === 0 || cb === 0) return 0;

  const diffPpm = mulDiv(a.elecJ, PPM, ca) - mulDiv(b.elecJ, PPM, cb);
  // Moving cEff joules per unit of difference would exactly equalise the pair.
  const cEff = mulDiv(ca, cb, ca + cb);
  let flow = mulDiv(cEff, diffPpm, PPM);

  // The link's capacity applies to the net flow over the whole sub-step.
  flow = Math.min(flow, budgetJ - usedJ);
  flow = Math.max(flow, -budgetJ - usedJ);
  // Never take more than is there, never fill past capacity. (A generator may
  // be over capacity for the moment; its headroom then counts as zero.)
  if (flow > 0) flow = Math.min(flow, a.elecJ, Math.max(0, cb - b.elecJ));
  else if (flow < 0) flow = -Math.min(-flow, b.elecJ, Math.max(0, ca - a.elecJ));

  a.elecJ -= flow;
  b.elecJ += flow;
  link.powerFlowJ += flow;
  return flow;
}

/**
 * Electricity settles far faster than a physics step, so the links are swept
 * several times (forward, then backward) to bring every connected module
 * close to a common charge level, within each link's capacity.
 */
function relaxPower(state: SimState, dt: number): void {
  const links = state.links;
  const used: number[] = new Array(links.length).fill(0);
  for (let pass = 0; pass < state.config.powerRelaxPasses; pass++) {
    for (let i = 0; i < links.length; i++) {
      if (links[i].powerMaxW > 0) used[i] += powerFlow(state, links[i], links[i].powerMaxW * dt, used[i]);
    }
    for (let i = links.length - 1; i >= 0; i--) {
      if (links[i].powerMaxW > 0) used[i] += powerFlow(state, links[i], links[i].powerMaxW * dt, used[i]);
    }
  }
}

function consume(state: SimState, dt: number, events: SimEvent[]): void {
  const restartPpm = state.config.brownoutRestartChargePpm;
  for (const m of state.modules) {
    const type = typeOf(m);
    if (m.failed || m.overheated) {
      m.powered = false;
      continue;
    }
    if (type.loadW === 0) {
      m.powered = true;
      continue;
    }
    const need = type.loadW * dt;
    if (m.brownout) {
      // Stay off until the charge has properly recovered, so equipment does
      // not flick on and off at the edge.
      if (m.elecJ >= need && chargePpm(m) >= restartPpm) {
        m.brownout = false;
        emit(state, events, m.id, 'power-restored', `charge is back to ${Math.trunc(chargePpm(m) / 10_000)}%; equipment restarting`);
      }
    } else if (m.elecJ < need) {
      m.brownout = true;
      emit(state, events, m.id, 'brownout', `holds ${m.elecJ} J but needs ${need} J for this step`);
    }
    if (m.brownout) {
      m.powered = false;
    } else {
      // Every joule of electricity used becomes heat in the same module.
      m.elecJ -= need;
      m.thermalJ += need;
      m.consumedJ += need;
      m.powered = true;
    }
  }
}

function relaxHeat(state: SimState, dt: number): void {
  for (const link of state.links) {
    let wPerK = link.passiveWPerK;
    if (link.coolantWPerK > 0 && link.pumpModuleId >= 0 && state.modules[link.pumpModuleId].powered) {
      wPerK += link.coolantWPerK;
    }
    if (wPerK === 0) continue;
    const a = state.modules[link.a];
    const b = state.modules[link.b];
    const ca = typeOf(a).heatCapacityJPerK;
    const cb = typeOf(b).heatCapacityJPerK;
    const diffMilliK = mulDiv(a.thermalJ, 1000, ca) - mulDiv(b.thermalJ, 1000, cb);
    // Joules per kelvin of difference: what the link conducts in this step,
    // capped at the amount that would bring both ends to the same temperature.
    const perK = Math.min(wPerK * dt, mulDiv(ca, cb, ca + cb));
    let flow = mulDiv(perK, diffMilliK, 1000);
    if (flow > 0) flow = Math.min(flow, a.thermalJ);
    else if (flow < 0) flow = -Math.min(-flow, b.thermalJ);
    a.thermalJ -= flow;
    b.thermalJ += flow;
    link.heatFlowJ += flow;
  }
}

function radiate(state: SimState, dt: number): void {
  for (const m of state.modules) {
    const type = typeOf(m);
    if (type.radiatorPicoWPerK4 === 0) continue;
    // Stefan-Boltzmann: power = strength x T^4, worked in tenths of a kelvin.
    const deciK = mulDiv(m.thermalJ, 10, type.heatCapacityJPerK);
    const sq = deciK * deciK;
    const t4Over1000 = mulDiv(sq, sq, 10_000_000); // (T in K)^4 / 1000
    const watts = mulDiv(t4Over1000, type.radiatorPicoWPerK4, 1_000_000_000);
    const out = Math.min(watts * dt, m.thermalJ);
    m.thermalJ -= out;
    m.radiatedJ += out;
    state.ledger.radiatedOutJ += out;
  }
}

function protect(state: SimState, events: SimEvent[]): void {
  const margin = state.config.overheatRestartMarginMilliK;
  for (const m of state.modules) {
    const limit = typeOf(m).maxTempMilliK;
    const t = tempMilliK(m);
    if (!m.overheated && t > limit) {
      m.overheated = true;
      emit(state, events, m.id, 'overheat', `temperature ${fmtK(t)} is above the limit of ${fmtK(limit)}; equipment shut down`);
    } else if (m.overheated && t <= limit - margin) {
      m.overheated = false;
      emit(state, events, m.id, 'cooled', `temperature ${fmtK(t)} is back within limits; equipment restarting`);
    }
  }
}

export function physicsStep(state: SimState, dt: number, events: SimEvent[]): void {
  const offered = generate(state, dt);
  relaxPower(state, dt);
  curtail(state, offered);
  consume(state, dt, events);
  relaxHeat(state, dt);
  radiate(state, dt);
  protect(state, events);
  state.simSeconds += dt;
}
