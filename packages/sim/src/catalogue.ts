// Module types. Figures are in real units and loosely follow published
// space-station data (array output, radiator heat rejection, module mass).
// All content here is original to this project.

export interface ModuleType {
  id: string;
  name: string;
  /** Joules needed to warm the module by one kelvin. */
  heatCapacityJPerK: number;
  /** Electrical storage in joules: a real battery, or a small local bus buffer. */
  elecCapacityJ: number;
  /** Electrical draw while running, in watts. All of it ends up as heat in the module. */
  loadW: number;
  /** Electrical output in full sunlight, in watts. */
  generationW: number;
  /** Radiating strength (emissivity x Stefan-Boltzmann x area) in picowatts per K^4. 0 = none. */
  radiatorPicoWPerK4: number;
  /** Equipment shuts down above this temperature (millikelvin). */
  maxTempMilliK: number;
}

const KWH = 3_600_000;

export const CATALOGUE: Readonly<Record<string, ModuleType>> = {
  'solar-wing': {
    id: 'solar-wing',
    name: 'Solar Wing',
    heatCapacityJPerK: 1_000_000,
    elecCapacityJ: 2 * KWH,
    loadW: 0,
    generationW: 31_000,
    radiatorPicoWPerK4: 0,
    maxTempMilliK: 373_150,
  },
  'battery-bank': {
    id: 'battery-bank',
    name: 'Battery Bank',
    heatCapacityJPerK: 2_000_000,
    elecCapacityJ: 100 * KWH,
    loadW: 0,
    generationW: 0,
    radiatorPicoWPerK4: 0,
    maxTempMilliK: 318_150,
  },
  'core-node': {
    id: 'core-node',
    name: 'Core Node',
    heatCapacityJPerK: 12_000_000,
    elecCapacityJ: 2 * KWH,
    loadW: 3_000,
    generationW: 0,
    radiatorPicoWPerK4: 0,
    maxTempMilliK: 323_150,
  },
  habitat: {
    id: 'habitat',
    name: 'Habitat',
    heatCapacityJPerK: 12_600_000,
    elecCapacityJ: 2 * KWH,
    loadW: 4_000,
    generationW: 0,
    radiatorPicoWPerK4: 0,
    maxTempMilliK: 318_150,
  },
  'research-lab': {
    id: 'research-lab',
    name: 'Research Lab',
    heatCapacityJPerK: 12_600_000,
    elecCapacityJ: 2 * KWH,
    loadW: 8_000,
    generationW: 0,
    radiatorPicoWPerK4: 0,
    maxTempMilliK: 318_150,
  },
  'radiator-wing': {
    id: 'radiator-wing',
    name: 'Radiator Wing',
    heatCapacityJPerK: 500_000,
    elecCapacityJ: 2 * KWH,
    loadW: 1_000, // coolant pump
    generationW: 0,
    radiatorPicoWPerK4: 2_300_000, // about 45 m2 of panel at emissivity 0.9
    maxTempMilliK: 400_000,
  },
};
