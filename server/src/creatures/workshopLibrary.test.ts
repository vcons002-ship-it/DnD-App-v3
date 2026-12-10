import { expect, it } from 'vitest';
import { db, setMeta } from '../db.js';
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
    expect(seedWorkshopLibrary()).toBe(6);
    expect(getLibraryCreature('Ironbound Chest')).toMatchObject({ maxHp: 32 });

    const session = createSession('Workshop library');
    const queue = new AssetQueue(path.join(config.dataDir, 'workshop-library-test.json'), async () => {
      throw Error('An installed workshop model must never be generated on spawn.');
    });
    for (const name of ['Plate Spear Soldier', 'Black Werewolf', 'Grick', 'Oak Gate Door', 'Autumn Oak Tree', 'Mossy Granite Rock']) {
      const entry = getLibraryCreature(name)!;
      const model = WORKSHOP_MODELS_BY_ID.get(entry.modelType!)!;
      const template = createMonsterTemplate(session.id, { ...entry, source: 'manual', disposition: 'neutral' });
      const monster = instantiateMonster(template.id)!;
      const player = toPlayerMonster(monster);
      expect(player).toMatchObject({ modelType: model.id, icon: model.portrait.url });
      const attacks: Record<string, string[]> = {
        'Plate Spear Soldier': ['Spear'], 'Black Werewolf': ['Bite', 'Claws'], Grick: ['Tentacles', 'Beak'],
      };
      expect(monster.weapons.map(weapon => weapon.name)).toEqual(attacks[name] ?? []);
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

it('adds the Grick to installations that already seeded the original six workshop entries', () => {
  const rollback = new Error('roll back test database');
  expect(() => db.transaction(() => {
    setMeta(WORKSHOP_LIBRARY_MARKER, '1');
    expect(seedWorkshopLibrary()).toBe(1);
    expect(getLibraryCreature('Grick')).toMatchObject({
      modelType: 'grick', level: 2, maxHp: 27, armorClass: 14, darkvisionFt: 60,
      weapons: [
        { name: 'Tentacles', attackBonus: 4, range: '5 ft.', damage: '2d6+2', damageType: 'slashing' },
        { name: 'Beak', attackBonus: 4, range: '5 ft.', damage: '1d6+2', damageType: 'piercing' },
      ],
    });
    deleteLibraryCreature('Grick');
    expect(seedWorkshopLibrary()).toBe(0);
    expect(getLibraryCreature('Grick')).toBeNull();
    throw rollback;
  })()).toThrow(rollback);
});
