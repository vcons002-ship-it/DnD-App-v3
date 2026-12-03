import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  compareToCrBenchmark,
  crGuidanceFor,
  formatCreatureTypeParts,
  parseCreatureTypeParts,
} from '../../shared/creatureGuide.js';
import { __setRulebookForTest } from './assistant/rulebook.js';
import { getCreatureBuilderContext } from './creatures/context.js';
import { deleteLibraryCreature, saveLibraryCreature } from './library.js';
import { config } from './config.js';
import { createApiRouter } from './routes.js';
import type { IOServer } from './connections.js';

describe('creature creator guide and rulebook/library context', () => {
  const createdNames: string[] = [];

  afterEach(() => {
    __setRulebookForTest(null);
    while (createdNames.length > 0) {
      deleteLibraryCreature(createdNames.pop()!);
    }
  });

  it('parses/formats creature type parts and computes DMG CR benchmarks', () => {
    expect(parseCreatureTypeParts('Medium humanoid (goblinoid)')).toEqual({
      size: 'Medium',
      type: 'humanoid',
      subtype: 'goblinoid',
    });
    expect(parseCreatureTypeParts('Large dragon')).toEqual({
      size: 'Large',
      type: 'dragon',
      subtype: '',
    });
    expect(parseCreatureTypeParts('undead')).toEqual({
      size: 'Medium',
      type: 'undead',
      subtype: '',
    });
    expect(
      formatCreatureTypeParts({ size: 'Small', type: 'Human', subtype: 'goblinoid' }),
    ).toBe('Small human (goblinoid)');

    const crQuarter = crGuidanceFor(0.25);
    expect(crQuarter.label).toBe('1/4');
    expect(crQuarter.xp).toBe(50);
    expect(crQuarter.profBonus).toBe(2);

    const cr5 = crGuidanceFor(5);
    expect(cr5.ac).toBe(15);
    expect(cr5.hpMin).toBe(131);
    expect(cr5.saveDc).toBe(15);
    expect(compareToCrBenchmark(5, 138, 15).hpNote).toContain('On target for CR 5');
    expect(compareToCrBenchmark(5, 30, 19).hpNote).toContain('Glass cannon');
    expect(compareToCrBenchmark(5, 30, 19).acNote).toContain('Armored');
  });

  it('retrieves SRD fallback lore when no rulebook PDF is uploaded and boosts rulebook PDF citations when loaded', () => {
    __setRulebookForTest(null);
    const srdOnly = getCreatureBuilderContext({
      name: 'Wight',
      creatureType: 'Medium undead',
      cr: 3,
      field: 'damage',
    });
    expect(srdOnly.rulebookLoaded).toBe(false);
    expect(srdOnly.rulebookName).toBeNull();
    expect(srdOnly.lore.length).toBeGreaterThan(0);
    expect(srdOnly.lore.every((c) => c.source !== 'rulebook')).toBe(true);
    expect(srdOnly.similar.some((s) => s.creature.name === 'Wight')).toBe(true);
    expect(srdOnly.similar.some((s) => s.reasons.some((r) => r.includes('undead')))).toBe(true);

    __setRulebookForTest({
      name: 'Monster Manual 2024.pdf',
      uploadedAt: Date.now(),
      pages: 384,
      chunks: [
        {
          title: 'Goblinoids & Warbands',
          text: 'Goblinoids include goblins, hobgoblins, and bugbears united under martial Maglubiyet warbands.',
          page: 142,
          pageEnd: 143,
        },
      ],
    });
    const withBook = getCreatureBuilderContext({
      creatureType: 'Small humanoid (goblinoid)',
      cr: 0.25,
      field: 'identity',
    });
    expect(withBook.rulebookLoaded).toBe(true);
    expect(withBook.rulebookName).toBe('Monster Manual 2024.pdf');
    expect(withBook.lore[0]).toMatchObject({
      source: 'rulebook',
      title: 'Goblinoids & Warbands',
      page: 142,
    });
  });

  it('ranks Saved Library creatures alongside SRD and lets Library entries shadow same-named SRD entries', () => {
    createdNames.push('Frost Goblin', 'Goblin');
    saveLibraryCreature(
      {
        name: 'Frost Goblin',
        creatureType: 'Small humanoid (goblinoid)',
        level: 1,
        maxHp: 22,
        armorClass: 15,
        speed: '30 ft.',
        resistances: ['cold'],
        weaknesses: ['fire'],
        visualTags: ['frost', 'goblinoid'],
        actions: [{ name: 'Ice Dagger', description: '+5 to hit, 1d4+3 piercing plus 1d4 cold.' }],
        abilities: [{ name: 'Nimble Escape', description: 'Disengage or Hide as bonus action.' }],
      },
      true,
    );
    saveLibraryCreature(
      {
        name: 'Goblin',
        creatureType: 'Small humanoid (goblinoid)',
        level: 0.25,
        maxHp: 9,
        armorClass: 15,
        speed: '30 ft.',
        resistances: [],
        weaknesses: [],
        actions: [{ name: 'Scimitar', description: '+4 to hit, 1d6+2 slashing.' }],
        abilities: [],
      },
      true,
    );

    const ctx = getCreatureBuilderContext({
      name: 'Frost Shaman',
      creatureType: 'Small humanoid (goblinoid)',
      cr: 1,
      tags: ['frost', 'goblinoid'],
    });
    expect(ctx.similar[0].creature.name).toBe('Frost Goblin');
    expect(ctx.similar[0].creature.source).toBe('library');
    const goblinMatches = ctx.similar.filter((s) => s.creature.name === 'Goblin');
    expect(goblinMatches).toHaveLength(1);
    expect(goblinMatches[0].creature.source).toBe('library');
    expect(goblinMatches[0].creature.maxHp).toBe(9);
  });

  describe('GET /api/creatures/context HTTP route', () => {
    let server: Server;
    let base: string;
    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      app.use('/api', createApiRouter({} as IOServer));
      server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', resolve));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

    it('requires DM auth and returns lore + similar creatures', async () => {
      const unauth = await fetch(`${base}/api/creatures/context?creatureType=dragon&cr=10`);
      expect(unauth.status).toBe(403);

      const res = await fetch(
        `${base}/api/creatures/context?creatureType=Large+dragon&cr=10&field=damage`,
        { headers: { 'x-dm-passphrase': config.dmPassphrase } },
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        rulebookLoaded: boolean;
        lore: unknown[];
        similar: { creature: { name: string } }[];
      };
      expect(body.rulebookLoaded).toBe(false);
      expect(body.lore.length).toBeGreaterThan(0);
      expect(body.similar.some((s) => s.creature.name === 'Young Red Dragon')).toBe(true);
    });
  });
});
