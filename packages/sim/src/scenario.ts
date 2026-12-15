// Starting layouts. A scenario is a list of modules and the links between
// them; config.json picks one by name.

export interface ScenarioModule {
  type: string;
  name: string;
  /** Position in the debug view only; has no effect on the simulation. */
  x: number;
  y: number;
  /** Starting electrical charge, in parts per million of capacity. */
  chargePpm: number;
}

export interface ScenarioLink {
  /** Indexes into the scenario's module list. */
  a: number;
  b: number;
  /** Most electrical power the link can carry, in watts. 0 = no power connection. */
  powerMaxW: number;
  /** Heat conducted through structure, in watts per kelvin of difference. */
  passiveWPerK: number;
  /** Extra heat carried by pumped coolant, in watts per kelvin, while the pump runs. */
  coolantWPerK: number;
  /** Index of the module whose pump drives the coolant, or -1 for none. */
  pumpModule: number;
}

export interface Scenario {
  name: string;
  modules: ScenarioModule[];
  links: ScenarioLink[];
}

const starterStation: Scenario = {
  name: 'starter-station',
  modules: [
    { type: 'solar-wing', name: 'Solar Wing', x: 125, y: 90, chargePpm: 600_000 },
    { type: 'battery-bank', name: 'Battery Bank', x: 125, y: 350, chargePpm: 600_000 },
    { type: 'core-node', name: 'Core Node', x: 470, y: 220, chargePpm: 600_000 },
    { type: 'habitat', name: 'Habitat', x: 860, y: 220, chargePpm: 600_000 },
    { type: 'research-lab', name: 'Research Lab', x: 860, y: 450, chargePpm: 600_000 },
    { type: 'radiator-wing', name: 'Radiator Wing', x: 470, y: 450, chargePpm: 600_000 },
  ],
  links: [
    { a: 0, b: 2, powerMaxW: 60_000, passiveWPerK: 5, coolantWPerK: 0, pumpModule: -1 },
    { a: 1, b: 2, powerMaxW: 60_000, passiveWPerK: 20, coolantWPerK: 0, pumpModule: -1 },
    { a: 2, b: 3, powerMaxW: 60_000, passiveWPerK: 20, coolantWPerK: 4_000, pumpModule: 5 },
    { a: 3, b: 4, powerMaxW: 60_000, passiveWPerK: 20, coolantWPerK: 4_000, pumpModule: 5 },
    { a: 2, b: 5, powerMaxW: 60_000, passiveWPerK: 5, coolantWPerK: 4_000, pumpModule: 5 },
  ],
};

export const SCENARIOS: Readonly<Record<string, Scenario>> = {
  [starterStation.name]: starterStation,
};
