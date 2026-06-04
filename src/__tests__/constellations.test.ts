/**
 * Invariants for the generated constellation data.
 *
 * `src/data/constellations.json` is produced by `_analysis/extract.js` from the
 * Unity prefabs — never hand-edited. The game engine in ConstellationGame.tsx
 * leans on several properties of that data that aren't obvious from the types:
 * it indexes stars by array position (never reads `star.index`), assumes at
 * least two stars per constellation, and pans the completion camera to the
 * bbox centroid. If a regenerated JSON ever violated those, the game would
 * break in confusing ways at runtime. These tests turn that into a fast failure.
 */
import {
  CONSTELLATIONS,
  CONSTELLATION_KEYS,
  getConstellation,
  randomConstellationKey,
} from '../constellations';
import { CONSTELLATION_IMAGES } from '../assets';

describe('constellation data', () => {
  it('has the expected number of constellations', () => {
    expect(CONSTELLATION_KEYS.length).toBe(20);
  });

  it.each(CONSTELLATION_KEYS)('"%s" is well-formed', key => {
    const c = CONSTELLATIONS[key];
    expect(typeof c.name).toBe('string');
    expect(c.name.length).toBeGreaterThan(0);

    // The engine needs an anchor + a target to start, and pans to the
    // midpoint of pairs — fewer than 2 stars has no defined behavior.
    expect(c.stars.length).toBeGreaterThanOrEqual(2);
  });

  it.each(CONSTELLATION_KEYS)(
    '"%s" stars are densely indexed 0..N-1 in array order',
    key => {
      // The engine addresses stars by array position (stars[progress]) and
      // never reads star.index — so position MUST equal index.
      CONSTELLATIONS[key].stars.forEach((star, i) => {
        expect(star.index).toBe(i);
        expect(Number.isFinite(star.x)).toBe(true);
        expect(Number.isFinite(star.y)).toBe(true);
      });
    },
  );

  it.each(CONSTELLATION_KEYS)('"%s" bbox bounds every star', key => {
    const { stars, bbox } = CONSTELLATIONS[key];
    for (const s of stars) {
      expect(s.x).toBeGreaterThanOrEqual(bbox.minX);
      expect(s.x).toBeLessThanOrEqual(bbox.maxX);
      expect(s.y).toBeGreaterThanOrEqual(bbox.minY);
      expect(s.y).toBeLessThanOrEqual(bbox.maxY);
    }
    expect(bbox.minX).toBeLessThanOrEqual(bbox.maxX);
    expect(bbox.minY).toBeLessThanOrEqual(bbox.maxY);
  });

  it('has completion artwork for every constellation', () => {
    // A missing entry would render a blank completion screen for that one.
    for (const key of CONSTELLATION_KEYS) {
      expect(CONSTELLATION_IMAGES[key]).toBeDefined();
    }
  });
});

describe('loader helpers', () => {
  it('getConstellation returns the keyed entry', () => {
    const key = CONSTELLATION_KEYS[0];
    expect(getConstellation(key)).toBe(CONSTELLATIONS[key]);
  });

  it('randomConstellationKey only ever returns a known key', () => {
    for (let i = 0; i < 200; i++) {
      expect(CONSTELLATION_KEYS).toContain(randomConstellationKey());
    }
  });
});
