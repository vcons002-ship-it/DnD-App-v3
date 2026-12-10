import { expect, it } from 'vitest';
import { db } from '../db.js';
import { AssetQueue } from '../assets/queue.js';
import { config } from '../config.js';
import { getLibraryCreature, saveLibraryCreature, deleteLibraryCreature,
  seedWorkshopLibrary, WORKSHOP_LIBRARY_MARKER } from '../library.js';
import { createMonsterTemplate, createSession, instantiateMonster } from '../sessions.js';
import { toPlayerMonster } from '../visibility.js';
import { WORKSHOP_MODELS_BY_ID } from '../../../shared/workshopModels.js';
import path from 'node:path';

it('seeds placeable workshop models and preserves existing library entries', () => {
  const rollback = new Error('roll back test database');
  expect(() => db.transaction(() => {
    saveLibraryCreature({ name: 'ironbound chest', objectKind: 'chest', maxHp: 32 }, true);
    expect(seedWorkshopLibrary()).toBe(5);
    expect(getLibraryCreature('Ironbound Chest')).toMatchObject({ maxHp: 32 });

    const session = createSession('Workshop library');
    const queue = new AssetQueue(path.join(config.dataDir, 'workshop-library-test.json'), async () => {
      throw Error('An installed workshop model must never be generated on spawn.');
    });
    for (const name of ['Plate Spear Soldier', 'Black Werewolf', 'Oak Gate Door', 'Autumn Oak Tree', 'Mossy Granite Rock']) {
      const entry = getLibraryCreature(name)!;
      const model = WORKSHOP_MODELS_BY_ID.get(entry.modelType!)!;
      const template = createMonsterTemplate(session.id, { ...entry, source: 'manual', disposition: 'neutral' });
      const monster = instantiateMonster(template.id)!;
      const player = toPlayerMonster(monster);
      expect(player).toMatchObject({ modelType: model.id, icon: model.portrait.url });
      expect(queue.enqueue(monster)).toBeUndefined();
      if (entry.objectKind) {
        const generated = `object-${entry.objectKind}-custom-1234abcd`;
        expect(toPlayerMonster({ ...monster, modelType: generated }).modelType).toBe(generated);
        expect(toPlayerMonster({ ...monster, modelType: 'dragon' }).modelType).toBeUndefined();
      }
    }

    deleteLibraryCreature('Oak Gate Door');
    expect(seedWorkshopLibrary()).toBe(0);
    expect(getLibraryCreature('Oak Gate Door')).toBeNull();
    // Recreate the installation state without a name collision.
    deleteLibraryCreature('Ironbound Chest');
    db.prepare('DELETE FROM app_meta WHERE key = ?').run(WORKSHOP_LIBRARY_MARKER);
    expect(seedWorkshopLibrary()).toBe(2);
    expect(getLibraryCreature('Ironbound Chest')).toMatchObject({ objectKind: 'chest', modelType: 'ironbound-chest' });
    expect(queue.snapshot().jobs).toEqual([]);
    throw rollback;
  })()).toThrow(rollback);
});
