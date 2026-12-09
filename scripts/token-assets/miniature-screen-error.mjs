// Fixed-scale CPU previews. Report error per unit of base diameter so the
// browser can convert it to CSS pixels without inspecting any mesh vertices.
import {Matrix4, Vector3} from 'three';

const samplesPerBase = 256;
const angles = [
  [0, 90], [0, 25], [90, 25], [180, 25], [270, 25],
  [45, 55], [135, 55], [225, 55], [315, 55],
];

function surface(node, primitive) {
  const position = primitive.getAttribute('POSITION');
  const matrix = new Matrix4().fromArray(node.getWorldMatrix());
  const vertices = new Float32Array(position.getCount() * 3);
  const point = new Vector3();
  for (let i = 0; i < position.getCount(); i++) {
    point.fromArray(position.getElement(i, [])).applyMatrix4(matrix).toArray(vertices, i * 3);
  }
  return {vertices, indices: primitive.getIndices().getArray()};
}

function project(vertices, azimuth, elevation, scale) {
  const x = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
  const look = new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const y = new Vector3().crossVectors(look, x);
  const point = new Vector3(), result = new Float32Array(vertices.length);
  for (let i = 0; i < vertices.length; i += 3) {
    point.fromArray(vertices, i);
    result[i] = point.dot(x) * scale;
    result[i + 1] = point.dot(y) * scale;
    result[i + 2] = point.dot(look) * scale;
  }
  return result;
}

function raster(projected, indices, frame) {
  const {left, bottom, width, height} = frame;
  const depth = new Float32Array(width * height).fill(-Infinity);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ax = projected[a] - left, ay = projected[a + 1] - bottom, az = projected[a + 2];
    const bx = projected[b] - left - ax, by = projected[b + 1] - bottom - ay;
    const cx = projected[c] - left - ax, cy = projected[c + 1] - bottom - ay;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-8) continue;
    const x0 = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx) - .5));
    const x1 = Math.min(width - 1, Math.floor(ax + Math.max(0, bx, cx) - .5));
    const y0 = Math.max(0, Math.ceil(ay + Math.min(0, by, cy) - .5));
    const y1 = Math.min(height - 1, Math.floor(ay + Math.max(0, by, cy) - .5));
    const bz = projected[b + 2] - az, cz = projected[c + 2] - az;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + .5 - ax, dy = y + .5 - ay;
      const u = (dx * cy - dy * cx) / det, v = (dy * bx - dx * by) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = az + u * bz + v * cz, index = y * width + x;
      if (z > depth[index]) depth[index] = z;
    }
  }
  return depth;
}

function differences(reference, candidate, width) {
  let covered = 0, mismatches = 0, samples = 0;
  const depthErrors = new Uint32Array(65);
  for (let i = width; i < reference.length - width; i++) {
    const a = reference[i], b = candidate[i];
    if (a === -Infinity && b === -Infinity) continue;
    covered++;
    if (a === -Infinity || b === -Infinity) { mismatches++; continue; }
    // Depth discontinuities are unstable around silhouettes and overlaps.
    // Coverage already accounts for outlines. Measure the local surface here.
    if (depthEdge(reference, i, width, a) || depthEdge(candidate, i, width, b)) continue;
    depthErrors[Math.min(64, Math.ceil(Math.abs(a - b) * 8))]++;
    samples++;
  }
  let count = 0;
  const depth = depthErrors.findIndex(value => (count += value) >= samples * .98) / 8;
  // Area divided by the equivalent silhouette diameter estimates the width
  // of a changed outline. Sparse subpixel differences stay inexpensive.
  const outline = mismatches / Math.sqrt(Math.max(covered, 1));
  return Math.max(outline, depth);
}

function depthEdge(depth, index, width, value) {
  return Math.abs(depth[index - 1] - value) > 4 || Math.abs(depth[index + 1] - value) > 4 ||
    Math.abs(depth[index - width] - value) > 4 || Math.abs(depth[index + width] - value) > 4;
}

export function measureMiniatureScreenError(reference, comparisons, baseDiameter) {
  if (!Number.isFinite(baseDiameter) || baseDiameter <= 0) throw Error('Missing miniature base diameter');
  const meshes = [reference, ...comparisons].map(({node, primitive}) => surface(node, primitive));
  const errors = new Float64Array(comparisons.length);
  for (const [yaw, pitch] of angles) {
    const scale = samplesPerBase / baseDiameter;
    const projections = meshes.map(({vertices}) => project(vertices, yaw * Math.PI / 180, pitch * Math.PI / 180, scale));
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (const points of projections) for (let i = 0; i < points.length; i += 3) {
      left = Math.min(left, points[i]); right = Math.max(right, points[i]);
      bottom = Math.min(bottom, points[i + 1]); top = Math.max(top, points[i + 1]);
    }
    left = Math.floor(left) - 1; bottom = Math.floor(bottom) - 1;
    const width = Math.ceil(right) + 1 - left, height = Math.ceil(top) + 1 - bottom;
    if (width * height > 2_000_000) throw Error('Miniature exceeds the screen-error measurement bounds');
    const frame = {left, bottom, width, height};
    const detailed = raster(projections[0], meshes[0].indices, frame);
    for (let i = 0; i < comparisons.length; i++) {
      const reduced = raster(projections[i + 1], meshes[i + 1].indices, frame);
      errors[i] = Math.max(errors[i], differences(detailed, reduced, width) / samplesPerBase);
    }
  }
  return Array.from(errors);
}

/** Candidates are ordered by triangle count, with identical UVs and materials. */
export function chooseMiniatureDetail(baseError, candidates, pixelBudget, reviewPixels) {
  if (baseError * reviewPixels <= pixelBudget) return undefined;
  const useful = candidates.filter(candidate => candidate.error < baseError * .75);
  return useful.find(candidate => candidate.error * reviewPixels <= pixelBudget)
    ?? useful.reduce((best, candidate) => !best || candidate.error < best.error ? candidate : best, undefined);
}
