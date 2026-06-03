import data from './data/constellations.json';

export type Star = { index: number; x: number; y: number };
export type Constellation = {
  name: string;
  sprite: string;
  stars: Star[];
  bbox: { minX: number; maxX: number; minY: number; maxY: number };
};

export const CONSTELLATIONS: Record<string, Constellation> = data as any;

// Display order keyed by slug.
export const CONSTELLATION_KEYS = Object.keys(CONSTELLATIONS);

export function getConstellation(key: string): Constellation {
  return CONSTELLATIONS[key];
}

export function randomConstellationKey(): string {
  const i = Math.floor(Math.random() * CONSTELLATION_KEYS.length);
  return CONSTELLATION_KEYS[i];
}
