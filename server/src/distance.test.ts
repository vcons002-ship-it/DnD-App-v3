import { describe, it, expect } from 'vitest';
import {
  DISTANCE_TOLERANCE_FT,
  tokenDistanceFt,
  tokensWithin5ft,
  tokensWithinDistanceFt,
  withinDistanceFt,
} from '../../shared/distance.js';

// A standard map: a 50-px grid cell = 5 ft (0.1 ft/px).
const map = { feetPerSquare: 5, gridSizePx: 50 } as const;
const tok = (x: number, y: number, widthFt = 5) => ({ x, y, widthFt });

describe('tokenDistanceFt / tokensWithin5ft (edge-to-edge)', () => {
  it('touching orthogonal and diagonal 5-ft tokens have 0 ft edge distance', () => {
    expect(tokenDistanceFt(tok(0, 0), tok(50, 0), map)).toBeCloseTo(0);
    expect(tokensWithin5ft(tok(0, 0), tok(50, 0), map)).toBe(true);
    expect(tokenDistanceFt(tok(0, 0), tok(50, 50), map)).toBeCloseTo(0);
    expect(tokensWithin5ft(tok(0, 0), tok(50, 50), map)).toBe(true);
  });

  it('one empty 5-ft square between tokens is 5 ft (within 5 ft)', () => {
    expect(tokenDistanceFt(tok(0, 0), tok(100, 0), map)).toBeCloseTo(5);
    expect(tokensWithin5ft(tok(0, 0), tok(100, 0), map)).toBe(true);
  });

  it('two empty squares between (10 ft edge gap) is NOT within 5 ft', () => {
    expect(tokenDistanceFt(tok(0, 0), tok(150, 0), map)).toBeCloseTo(10);
    expect(tokensWithin5ft(tok(0, 0), tok(150, 0), map)).toBe(false);
  });

  it('measures Large (10 ft) and Small object (3 ft) footprints from their edges', () => {
    // Large (radius 5 ft) + Medium (radius 2.5 ft): touching at 7.5 ft center = 0 ft edge.
    expect(tokenDistanceFt(tok(0, 0, 10), tok(75, 0, 5), map)).toBeCloseTo(0);
    expect(tokensWithin5ft(tok(0, 0, 10), tok(75, 0, 5), map)).toBe(true);
    // One empty square (12.5 ft center -> 5 ft edge gap).
    expect(tokenDistanceFt(tok(0, 0, 10), tok(125, 0, 5), map)).toBeCloseTo(5);
    expect(tokensWithin5ft(tok(0, 0, 10), tok(125, 0, 5), map)).toBe(true);
    // Two empty squares (17.5 ft center -> 10 ft edge gap).
    expect(tokenDistanceFt(tok(0, 0, 10), tok(175, 0, 5), map)).toBeCloseTo(10);
    expect(tokensWithin5ft(tok(0, 0, 10), tok(175, 0, 5), map)).toBe(false);

    // Same Large creature on a width-calibrated map with coarse visual grid (15.8 ft/sq).
    const wideGridMap = { feetPerSquare: 15.8, gridSizePx: 50 } as const;
    const pxPerFt = wideGridMap.gridSizePx / wideGridMap.feetPerSquare;
    expect(tokenDistanceFt(tok(0, 0, 10), tok(12.5 * pxPerFt, 0, 5), wideGridMap)).toBeCloseTo(5, 1);
    expect(tokensWithin5ft(tok(0, 0, 10), tok(12.5 * pxPerFt, 0, 5), wideGridMap)).toBe(true);

    // Small object (3 ft) + Medium PC (5 ft): 4 ft center = touching (0 ft); 9 ft center = 5 ft edge; 12 ft center = 8 ft edge.
    expect(tokenDistanceFt(tok(0, 0, 5), tok(40, 0, 3), map)).toBeCloseTo(0);
    expect(tokenDistanceFt(tok(0, 0, 5), tok(90, 0, 3), map)).toBeCloseTo(5);
    expect(tokensWithin5ft(tok(0, 0, 5), tok(90, 0, 3), map)).toBe(true);
    expect(tokenDistanceFt(tok(0, 0, 5), tok(120, 0, 3), map)).toBeCloseTo(8);
    expect(tokensWithin5ft(tok(0, 0, 5), tok(120, 0, 3), map)).toBe(false);
  });

  it('overlapping tokens are 0 ft apart', () => {
    expect(tokenDistanceFt(tok(20, 20), tok(20, 20), map)).toBe(0);
  });

  it('measures from enlarged miniatureWidthFt edge when larger than widthFt without shrinking smaller bases', () => {
    const medium = tok(1963.2, 622.6, 5);
    const enlargedDragon = { x: 1924.6, y: 633.7, widthFt: 7.5, miniatureWidthFt: 13.5 };
    const halfGridMap = { feetPerSquare: 5, gridSizePx: 25 } as const;
    expect(tokenDistanceFt(medium, enlargedDragon, halfGridMap)).toBeLessThanOrEqual(5);
    expect(tokensWithin5ft(medium, enlargedDragon, halfGridMap)).toBe(true);

    const smallerMini = { x: 100, y: 0, widthFt: 10, miniatureWidthFt: 4 };
    expect(tokenDistanceFt(tok(0, 0, 5), smallerMini, map)).toBeCloseTo(2.5);
  });

  it('keeps widthFt=0 point queries centered regardless of miniatureWidthFt', () => {
    const pointCaster = { x: 0, y: 0, widthFt: 0, miniatureWidthFt: 13.5 };
    expect(tokenDistanceFt(pointCaster, { x: 100, y: 0, widthFt: 0, miniatureWidthFt: 13.5 }, map)).toBeCloseTo(10);
  });

  it('forgives slightly inexact placements up to DISTANCE_TOLERANCE_FT without accepting far tokens', () => {
    expect(DISTANCE_TOLERANCE_FT).toBe(1.5);
    // 5.3 ft & 6.5 ft edge gaps are accepted; 7.0 ft & 10 ft edge gaps are beyond 5 + 1.5 ft.
    expect(tokensWithin5ft(tok(0, 0), tok(103, 0), map)).toBe(true);
    expect(tokensWithin5ft(tok(0, 0), tok(115, 0), map)).toBe(true);
    expect(tokensWithin5ft(tok(0, 0), tok(120, 0), map)).toBe(false);
    expect(tokensWithin5ft(tok(0, 0), tok(150, 0), map)).toBe(false);

    // Generic ranged helper behaves identically for 30 ft and 60 ft edge thresholds.
    expect(withinDistanceFt(31.5, 30)).toBe(true);
    expect(withinDistanceFt(32, 30)).toBe(false);
    expect(tokensWithinDistanceFt(tok(0, 0), tok(662, 0), 60, map)).toBe(true);
    expect(tokensWithinDistanceFt(tok(0, 0), tok(670, 0), 60, map)).toBe(false);
  });
});
