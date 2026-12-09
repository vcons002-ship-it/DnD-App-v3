/** Build a Blender-compatible bake target and attach the result to the original GLB. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import sharp from 'sharp';
import { createDeliveryIO, geometryFingerprint, texturePixels } from './lossless_delivery.mjs';

const [operation, ...args] = process.argv.slice(2);
const io = await createDeliveryIO();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function paintedBody(doc) {
  const body = doc.getRoot().listNodes().filter(node =>
    node.getMesh()?.listPrimitives().some(primitive => primitive.getMaterial()?.getBaseColorTexture()));
  assert.equal(body.length, 1, 'Expected one painted body');
  const [node] = body;
  const [primitive, ...others] = node.getMesh().listPrimitives();
  assert.equal(others.length, 0, 'Expected one painted primitive');
  assert(primitive.getAttribute('TEXCOORD_0'));
  return { node, material: primitive.getMaterial() };
}

if (operation === 'prepare') {
  const [coarse, input, receipt, target, placement] = args;
  const metadata = JSON.parse(await fs.readFile(receipt, 'utf8'));
  const { scale, translation, matchedLandmarks } = metadata.alignment;
  assert(scale > 0 && Number.isFinite(scale) && matchedLandmarks >= 100);
  assert(translation.length === 3 && translation.every(Number.isFinite));
  const inputBytes = await fs.readFile(input);
  assert.equal(hash(inputBytes), metadata.sha256, 'Close-up mesh differs from verified fit');
  const source = await io.read(coarse);
  const sourceMeshes = source.getRoot().listNodes().filter(node => node.getMesh());
  assert.equal(sourceMeshes.length, 1, 'Expected a single native Hunyuan mesh');
  const sourceMatrix = sourceMeshes[0].getWorldMatrix();
  assert.deepEqual(sourceMatrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const positions = sourceMeshes[0].getMesh().listPrimitives()[0].getAttribute('POSITION');
  const low = positions.getMin([]), high = positions.getMax([]);
  const extent = Math.max(...high.map((value, axis) => value - low[axis]));
  assert(extent > 0 && Number.isFinite(extent));
  // Direct3D centers its donor and normalizes its longest axis to 0.95.
  const center = low.map((value, axis) => (value + high[axis]) * .5 * scale + translation[axis]);
  await fs.writeFile(placement, JSON.stringify({ center, donorScale: extent / .95 * scale, fitScale: scale }));

  const doc = await io.readBinary(inputBytes);
  const { node, material } = paintedBody(doc);
  assert(!material.getNormalTexture(), 'Existing material normal map takes precedence');
  // The bake needs UVs and normals. Dropping other maps here avoids decoding
  // large color atlases in Blender and leaves the delivery file untouched.
  for (const texture of doc.getRoot().listTextures()) texture.dispose();
  for (const extension of doc.getRoot().listExtensionsUsed()) extension.dispose();
  node.setName('Direct3D Bake Body');
  await io.write(target, doc);
} else if (operation === 'attach') {
  const [input, map, output] = args;
  const doc = await io.read(input);
  const original = (await io.writeJSON(doc)).json;
  const geometry = geometryFingerprint(doc);
  const textureHashes = doc.getRoot().listTextures().map(texture => hash(texture.getImage()));
  const { material } = paintedBody(doc);
  assert(!material.getNormalTexture(), 'Existing material normal map takes precedence');
  const png = await fs.readFile(map);
  const metadata = await sharp(png).metadata();
  assert.deepEqual([metadata.width, metadata.height, metadata.channels], [1024, 1024, 3]);
  const webp = await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
  const useWebp = webp.length < png.length &&
    JSON.stringify(await texturePixels(webp)) === JSON.stringify(await texturePixels(png));
  const payload = useWebp ? webp : png;
  const mime = useWebp ? 'image/webp' : 'image/png';
  if (useWebp) {
    const { EXTTextureWebP } = await import('@gltf-transform/extensions');
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }
  const normal = doc.createTexture('Direct3D detail normal').setImage(payload).setMimeType(mime);
  material.setNormalTexture(normal).setNormalScale(.5);
  const outputBytes = await io.writeBinary(doc);
  const check = await io.readBinary(outputBytes);
  assert.deepEqual(geometryFingerprint(check), geometry);
  const { material: actualBody } = paintedBody(check);
  const loadedNormal = actualBody.getNormalTexture();
  assert.equal(hash(loadedNormal.getImage()), hash(payload));
  assert.equal(actualBody.getNormalScale(), .5);
  assert.deepEqual(check.getRoot().listTextures().filter(texture => texture !== loadedNormal).map(texture => hash(texture.getImage())), textureHashes);
  actualBody.setNormalTexture(null).setNormalScale(1);
  loadedNormal.dispose();
  const checked = (await io.writeJSON(check)).json;
  for (const key of ['nodes', 'scenes', 'materials']) assert.deepEqual(checked[key], original[key]);
  await fs.writeFile(output, outputBytes);
} else {
  throw Error('Expected prepare or attach');
}
