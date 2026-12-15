import { readFileSync } from 'node:fs';
import { parseConfig, type Config, type SimConfig } from '../src/index.ts';

export function rawConfig(): Record<string, Record<string, unknown>> {
  return JSON.parse(readFileSync(new URL('../../../config.json', import.meta.url), 'utf8'));
}

export function loadConfig(): Config {
  return parseConfig(rawConfig());
}

export function simConfig(overrides: Partial<SimConfig> = {}): SimConfig {
  return { ...loadConfig().sim, ...overrides };
}

// Module indexes in the starter-station scenario.
export const SOLAR = 0;
export const BATTERY = 1;
export const CORE = 2;
export const HABITAT = 3;
export const LAB = 4;
export const RADIATOR = 5;
