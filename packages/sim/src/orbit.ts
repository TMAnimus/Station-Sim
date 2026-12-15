// Day and night. Each orbit is sunlit first and ends in eclipse.

/** Sunlit seconds accumulated from time 0 up to time t. */
function sunlitUpTo(t: number, period: number, eclipse: number): number {
  const sunlitPerOrbit = period - eclipse;
  return Math.floor(t / period) * sunlitPerOrbit + Math.min(t % period, sunlitPerOrbit);
}

/** Seconds of sunlight within [t0, t0 + dt). */
export function sunlitSeconds(t0: number, dt: number, period: number, eclipse: number): number {
  return sunlitUpTo(t0 + dt, period, eclipse) - sunlitUpTo(t0, period, eclipse);
}

export function inSunlight(t: number, period: number, eclipse: number): boolean {
  return t % period < period - eclipse;
}
