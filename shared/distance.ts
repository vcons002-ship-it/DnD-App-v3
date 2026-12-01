// The app's first location/distance-based combat helper. Framework-free so the
// server applies it authoritatively. Computes whether two tokens are "within 5
// ft" of each other on their map — used for the prone-target advantage rule and
// the auto-crit-vs-incapacitated rule.
import type { MapState, Token } from './types.js';

type Scale = Pick<MapState, 'feetPerSquare' | 'gridSizePx'> | null | undefined;
type Tok = Pick<Token, 'x' | 'y' | 'widthFt'> & Partial<Pick<Token, 'miniatureWidthFt'>>;

function effectiveWidthFt(t: Tok): number {
  return t.widthFt > 0 ? Math.max(t.widthFt, t.miniatureWidthFt ?? 0) : 0;
}

/**
 * Edge-to-edge Chebyshev distance between two tokens in feet (touching = 0 ft,
 * one empty 5-ft square between = 5 ft). Each token subtracts half of its
 * footprint (or enlarged miniature base, so standing beside a large figure stays
 * in reach). Point queries (`widthFt === 0`) have radius 0 and remain centered.
 */
export function tokenDistanceFt(a: Tok, b: Tok, map: Scale): number {
  const fps = map && map.feetPerSquare > 0 ? map.feetPerSquare : 5;
  const gs = map && map.gridSizePx > 0 ? map.gridSizePx : 50;
  const fpp = fps / gs; // feet per pixel (matches the client's grid scale)
  const chebFt = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * fpp;
  const radiiFt = effectiveWidthFt(a) / 2 + effectiveWidthFt(b) / 2;
  return Math.max(0, chebFt - radiiFt);
}

/** Relaxed margin (ft) so slightly inexact free-placed tokens/spells and rounded
 *  displays (e.g. 5.4 ft shown as "5 ft") never fail a range or reach check. */
export const DISTANCE_TOLERANCE_FT = 1.5;

export function withinDistanceFt(
  distanceFt: number,
  maxFt: number,
  toleranceFt = DISTANCE_TOLERANCE_FT,
): boolean {
  return distanceFt <= maxFt + toleranceFt + 1e-6;
}

export function tokensWithinDistanceFt(
  a: Tok,
  b: Tok,
  maxFt: number,
  map: Scale,
  toleranceFt = DISTANCE_TOLERANCE_FT,
): boolean {
  return withinDistanceFt(tokenDistanceFt(a, b, map), maxFt, toleranceFt);
}

/** Whether two tokens are within 5 ft (adjacent / in melee reach). */
export function tokensWithin5ft(a: Tok, b: Tok, map: Scale): boolean {
  return tokensWithinDistanceFt(a, b, 5, map);
}
