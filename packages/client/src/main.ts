// Browser debug view. It only displays snapshots and sends commands; the
// simulation itself runs on the server.

import {
  chargePpm,
  inSunlight,
  tempMilliK,
  typeOf,
  type Command,
  type Config,
  type LinkState,
  type ModuleState,
  type SimEvent,
  type SimState,
} from '../../sim/src/index.ts';
import type { ClientMessage, ServerMessage, SnapshotMessage } from '../../server/src/protocol.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NODE_W = 196;
const NODE_H = 104;
const BAR_W = 84;
const MAX_EVENTS_SHOWN = 200;

const graph = document.querySelector<SVGSVGElement>('#graph')!;
const statsEl = document.querySelector<HTMLDivElement>('#stats')!;
const detailEl = document.querySelector<HTMLDivElement>('#detail')!;
const eventsEl = document.querySelector<HTMLOListElement>('#events')!;

let socket: WebSocket | null = null;
let config: Config | null = null;
let latest: SnapshotMessage | null = null;
// "?select=5" in the address opens the page with module 5 already selected.
const preselect = new URLSearchParams(location.search).get('select');
let selectedId: number | null = preselect !== null && /^\d+$/.test(preselect) ? Number(preselect) : null;
let builtFor = '';
let events: SimEvent[] = [];

interface NodeView {
  group: SVGGElement;
  stripe: SVGRectElement;
  temp: SVGTextElement;
  sub: SVGTextElement;
  status: SVGTextElement;
  bar: SVGRectElement;
  barLabel: SVGTextElement;
}
interface LinkView {
  line: SVGLineElement;
  power: SVGTextElement;
  heat: SVGTextElement;
}
let nodeViews: NodeView[] = [];
let linkViews: LinkView[] = [];

function svg<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function html<K extends keyof HTMLElementTagNameMap>(
  name: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(name);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// ---------- formatting ----------

const celsius = (milliK: number): string => ((milliK - 273_150) / 1000).toFixed(1) + ' °C';
const kw = (watts: number): string => (watts / 1000).toFixed(1) + ' kW';
const kwh = (joules: number): string => (joules / 3_600_000).toFixed(1) + ' kWh';

function simClock(simSeconds: number): string {
  const day = Math.floor(simSeconds / 86_400) + 1;
  const h = Math.floor((simSeconds % 86_400) / 3600);
  const m = Math.floor((simSeconds % 3600) / 60);
  return `day ${day}, ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Blue when cold, red at the module's limit. */
function tempColor(milliK: number, limitMilliK: number): string {
  const cold = 273_150;
  const f = Math.min(1, Math.max(0, (milliK - cold) / (limitMilliK - cold)));
  return `hsl(${Math.round(210 - 210 * f)} 75% 55%)`;
}

type Tone = 'ok' | 'warn' | 'bad';

function statusOf(m: ModuleState): { label: string; tone: Tone; cls: string } {
  if (m.failed) return { label: 'FAILED', tone: 'bad', cls: 'state-failed' };
  if (m.overheated) return { label: 'OVERHEAT', tone: 'bad', cls: 'state-overheat' };
  if (m.brownout) return { label: 'BROWNOUT', tone: 'warn', cls: 'state-brownout' };
  return { label: 'RUNNING', tone: 'ok', cls: 'state-ok' };
}

const EVENT_TONE: Record<SimEvent['kind'], Tone> = {
  failed: 'bad',
  overheat: 'bad',
  brownout: 'warn',
  rejected: 'warn',
  repaired: 'ok',
  cooled: 'ok',
  'power-restored': 'ok',
};

// ---------- graph ----------

function buildGraph(state: SimState): void {
  graph.replaceChildren();
  const linkLayer = svg('g');
  const labelLayer = svg('g');
  const nodeLayer = svg('g');
  graph.append(linkLayer, nodeLayer, labelLayer);

  linkViews = state.links.map((link) => {
    const a = state.modules[link.a];
    const b = state.modules[link.b];
    const line = svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'link-line' });
    linkLayer.append(line);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    labelLayer.append(svg('rect', { x: mx - 90, y: my - 17, width: 180, height: 34, rx: 4, class: 'link-label-bg' }));
    const power = svg('text', { x: mx, y: my - 3, 'text-anchor': 'middle', class: 'link-label power' });
    const heat = svg('text', { x: mx, y: my + 11, 'text-anchor': 'middle', class: 'link-label heat' });
    labelLayer.append(power, heat);
    return { line, power, heat };
  });

  nodeViews = state.modules.map((m) => {
    const x = m.x - NODE_W / 2;
    const y = m.y - NODE_H / 2;
    const group = svg('g', { class: 'node', tabindex: 0, role: 'button', 'aria-label': m.name });
    const box = svg('rect', { x, y, width: NODE_W, height: NODE_H, rx: 8, class: 'node-box' });
    const stripe = svg('rect', { x: x + 6, y: y + 8, width: 6, height: NODE_H - 16, rx: 3 });
    const name = svg('text', { x: x + 22, y: y + 22, class: 'node-name' }, m.name);
    const status = svg('text', { x: x + NODE_W - 10, y: y + 22, 'text-anchor': 'end', class: 'node-status' });
    const temp = svg('text', { x: x + 22, y: y + 50, class: 'node-temp' });
    const sub = svg('text', { x: x + 22, y: y + 68, class: 'node-sub' });
    const barBg = svg('rect', { x: x + 22, y: y + 80, width: BAR_W, height: 8, rx: 4, class: 'bar-bg' });
    const bar = svg('rect', { x: x + 22, y: y + 80, width: 0, height: 8, rx: 4, class: 'bar-fill' });
    const barLabel = svg('text', { x: x + NODE_W - 10, y: y + 88, 'text-anchor': 'end', class: 'node-sub' });
    group.append(box, stripe, name, status, temp, sub, barBg, bar, barLabel);
    const select = (): void => {
      selectedId = m.id;
      render();
    };
    group.addEventListener('click', select);
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select();
      }
    });
    nodeLayer.append(group);
    return { group, stripe, temp, sub, status, bar, barLabel };
  });
}

function flowText(label: string, joules: number, link: LinkState, state: SimState): string {
  const watts = Math.abs(joules) / state.config.tickSimSeconds;
  if (watts < 50) return `${label} idle`;
  const to = state.modules[joules > 0 ? link.b : link.a].name;
  return `${label} ${kw(watts)} → ${to}`;
}

function renderGraph(state: SimState): void {
  const tickSeconds = state.config.tickSimSeconds;
  state.links.forEach((link, i) => {
    const v = linkViews[i];
    const pumping = link.coolantWPerK > 0 && link.pumpModuleId >= 0 && state.modules[link.pumpModuleId].powered;
    v.line.setAttribute('class', pumping ? 'link-line coolant-on' : 'link-line');
    v.power.textContent = link.powerMaxW > 0 ? flowText('power', link.powerFlowJ, link, state) : '';
    v.heat.textContent = flowText('heat', link.heatFlowJ, link, state);
  });

  state.modules.forEach((m, i) => {
    const v = nodeViews[i];
    const type = typeOf(m);
    const t = tempMilliK(m);
    const st = statusOf(m);
    v.group.setAttribute('class', `node ${st.cls}${m.id === selectedId ? ' selected' : ''}`);
    v.stripe.setAttribute('fill', tempColor(t, type.maxTempMilliK));
    v.temp.textContent = celsius(t);
    v.status.textContent = st.label;
    v.status.setAttribute('class', `node-status ${st.tone}`);

    const parts: string[] = [];
    if (type.generationW > 0) parts.push(`makes ${kw(m.generatedJ / tickSeconds)}`);
    if (type.loadW > 0) parts.push(`uses ${kw(m.consumedJ / tickSeconds)}`);
    if (type.radiatorPicoWPerK4 > 0) parts.push(`sheds ${kw(m.radiatedJ / tickSeconds)}`);
    v.sub.textContent = parts.join(' · ') || 'storage';

    const ppm = chargePpm(m);
    v.bar.setAttribute('width', String((BAR_W * ppm) / 1_000_000));
    v.barLabel.textContent = `${Math.round(ppm / 10_000)}% charge`;
  });
}

// ---------- header, detail, events ----------

function stat(key: string, value: string, tone = ''): HTMLSpanElement {
  const wrap = html('span');
  wrap.append(html('span', 'k', key), html('span', tone, value));
  return wrap;
}

function renderStats(snap: SnapshotMessage): void {
  const s = snap.state;
  const cfg = s.config;
  const sunlit = inSunlight(s.simSeconds, cfg.orbitPeriodSeconds, cfg.eclipseSeconds);
  const diff = snap.audit.differenceJ;
  const hashWrap = html('span');
  hashWrap.append(html('span', 'k', `hash @ tick ${snap.hashTick}`), html('code', '', snap.hash));
  statsEl.replaceChildren(
    stat('tick', String(s.tick)),
    stat('sim time', simClock(s.simSeconds)),
    stat('orbit', sunlit ? 'sunlight' : 'eclipse'),
    stat('pace', `${config?.server.ticksPerSecond ?? '?'} ticks/s × ${cfg.tickSimSeconds} s`),
    stat('conservation', diff === 0 ? 'exact (0 J)' : `OFF BY ${diff} J`, diff === 0 ? 'ok' : 'bad'),
    stat('tick cost', `${snap.perf.lastTickMicros} µs (max ${snap.perf.maxTickMicros})`),
    hashWrap,
  );
}

function send(command: Command): void {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const msg: ClientMessage = { type: 'command', command };
  socket.send(JSON.stringify(msg));
}

let detailFor = -1;
let detailFailed: boolean | null = null;
const detailValues = new Map<string, HTMLElement>();

function buildDetail(m: ModuleState): void {
  const type = typeOf(m);
  detailValues.clear();
  const title = html('h3', '', m.name);
  const kind = html('p', 'muted', type.name === m.name ? `module ${m.id}` : `${type.name}, module ${m.id}`);
  const dl = html('dl');
  const rows = ['Status', 'Temperature', 'Limit', 'Charge', 'Load', 'Output', 'Radiating'];
  for (const row of rows) {
    const dd = html('dd');
    detailValues.set(row, dd);
    dl.append(html('dt', '', row), dd);
  }
  const button = html('button', m.failed ? 'fix' : 'danger', m.failed ? 'Repair' : 'Fail');
  button.addEventListener('click', () => send({ kind: m.failed ? 'repair' : 'fail', moduleId: m.id }));
  detailEl.replaceChildren(title, kind, dl, button);
  detailFor = m.id;
  detailFailed = m.failed;
}

function renderDetail(state: SimState): void {
  if (selectedId === null || !state.modules[selectedId]) {
    if (detailFor !== -1) {
      detailEl.replaceChildren(html('p', 'muted', 'Click a module to inspect it.'));
      detailFor = -1;
    }
    return;
  }
  const m = state.modules[selectedId];
  // Rebuild only when the module or its Fail/Repair button changes, so the
  // button is not replaced under the pointer ten times a second.
  if (detailFor !== m.id || detailFailed !== m.failed) buildDetail(m);
  const type = typeOf(m);
  const tickSeconds = state.config.tickSimSeconds;
  const set = (row: string, text: string): void => {
    detailValues.get(row)!.textContent = text;
  };
  set('Status', statusOf(m).label);
  set('Temperature', celsius(tempMilliK(m)));
  set('Limit', celsius(type.maxTempMilliK));
  set('Charge', `${kwh(m.elecJ)} of ${kwh(type.elecCapacityJ)}`);
  set('Load', type.loadW > 0 ? `${kw(m.consumedJ / tickSeconds)} of ${kw(type.loadW)}` : 'none');
  set('Output', type.generationW > 0 ? `${kw(m.generatedJ / tickSeconds)} of ${kw(type.generationW)}` : 'none');
  set('Radiating', type.radiatorPicoWPerK4 > 0 ? kw(m.radiatedJ / tickSeconds) : 'none');
}

function eventRow(e: SimEvent, state: SimState): HTMLLIElement {
  const li = html('li');
  const who = e.moduleId >= 0 ? (state.modules[e.moduleId]?.name ?? `module ${e.moduleId}`) : 'server';
  li.append(
    html('span', 'when', `t${e.tick} · ${simClock(e.simSeconds)}`),
    html('span', `kind ${EVENT_TONE[e.kind]}`, `${who}: ${e.kind}`),
    html('span', 'what', e.detail),
  );
  return li;
}

function renderEvents(state: SimState, fresh: SimEvent[] | 'all'): void {
  if (fresh === 'all') {
    eventsEl.replaceChildren(...events.slice(-MAX_EVENTS_SHOWN).reverse().map((e) => eventRow(e, state)));
  } else {
    eventsEl.querySelector('.empty')?.remove();
    for (const e of fresh) eventsEl.prepend(eventRow(e, state));
    while (eventsEl.children.length > MAX_EVENTS_SHOWN) eventsEl.lastElementChild!.remove();
  }
  if (eventsEl.children.length === 0) eventsEl.append(html('li', 'empty', 'Nothing has happened yet.'));
}

function render(): void {
  if (!latest) return;
  renderStats(latest);
  renderGraph(latest.state);
  renderDetail(latest.state);
}

// ---------- connection ----------

function onSnapshot(snap: SnapshotMessage): void {
  const first = latest === null;
  latest = snap;
  const key = `${snap.state.contentHash}:${snap.state.modules.length}:${snap.state.links.length}`;
  const rebuilt = key !== builtFor;
  if (rebuilt) {
    buildGraph(snap.state);
    builtFor = key;
    detailFor = -2; // force the detail panel to rebuild
  }
  events.push(...snap.events);
  if (events.length > 1000) events = events.slice(-1000);
  render();
  renderEvents(snap.state, first || rebuilt ? 'all' : snap.events);
}

function connect(): void {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/ws`);
  socket = ws;
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMessage;
    if (msg.type === 'hello') {
      config = msg.config;
      events = msg.events;
      latest = null;
    } else if (msg.type === 'snapshot') {
      onSnapshot(msg);
    }
  });
  ws.addEventListener('close', () => {
    statsEl.replaceChildren(stat('server', 'disconnected, retrying…', 'bad'));
    setTimeout(connect, 1000);
  });
}

statsEl.replaceChildren(stat('server', 'connecting…'));
connect();
