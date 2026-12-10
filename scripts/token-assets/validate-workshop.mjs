import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { createDeliveryIO } from '../../server/tools/asset-production/lossless_delivery.mjs';

const directory = new URL('../../client/public/miniatures/workshop/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('../../shared/workshopModels.json', import.meta.url), 'utf8'));
const io = await createDeliveryIO();
assert.equal(manifest.schemaVersion, 1);
assert.equal(new Set(manifest.models.map(model => model.id)).size, manifest.models.length);

async function verifiedFile(entry, stem, extension) {
  const filename = `${stem}-${entry.sha256.slice(0, 12)}.${extension}`;
  assert.match(entry.sha256, /^[a-f0-9]{64}$/);
  assert.equal(entry.url, `/miniatures/workshop/${filename}`);
  const bytes = await readFile(new URL(filename, directory));
  assert.equal(bytes.length, entry.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, entry.url);
  return bytes;
}

for (const model of manifest.models) {
  assert.match(model.id, /^[a-z0-9-]{1,48}$/);
  assert.match(model.sourceArtSha256, /^[a-f0-9]{64}$/);
  assert.equal(model.baseDiameter, 1);
  assert.deepEqual(model.baseCenter, [0, 0, 0]);
  const portrait = await sharp(await verifiedFile(model.portrait, model.id, 'webp')).metadata();
  assert.deepEqual([portrait.width, portrait.height, portrait.hasAlpha], [512, 512, true]);
  for (const [tier, entry] of [['base', model], ['high', model.highDetail]]) {
    if (!entry) continue;
    const bytes = await verifiedFile(entry, tier === 'high' ? model.id + '-high' : model.id, 'glb');
    assert(bytes.length <= 12 * 1024 * 1024);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    assert(json.buffers.every(buffer => !buffer.uri));
    assert(json.images.length && json.images.every(image => !image.uri && image.bufferView !== undefined));
    const doc = await io.readBinary(bytes);
    assert.equal(doc.getRoot().listAnimations().length + doc.getRoot().listSkins().length, 0);
    const triangles = doc.getRoot().listMeshes().flatMap(mesh => mesh.listPrimitives()).reduce((count, primitive) => {
      assert.equal(primitive.getMode(), 4);
      assert(primitive.getAttribute('POSITION').getArray().every(Number.isFinite));
      return count + primitive.getIndices().getCount() / 3;
    }, 0);
    assert.equal(triangles, entry.triangles);
    const hasPedestal = doc.getRoot().listNodes().some(node => node.getName().endsWith('_round_base'));
    assert.equal(hasPedestal, !model.objectKind);
    if (tier === 'high') {
      assert(triangles > model.triangles && triangles <= 200000);
      assert(Number.isInteger(entry.minPixels) && entry.minPixels >= 1 && entry.minPixels <= 10000);
    } else {
      assert(triangles > 0 && triangles <= 60000);
    }
    console.log(`${model.id} (${tier}): ${triangles} triangles, verified`);
  }
}
