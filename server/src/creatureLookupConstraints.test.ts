import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  applyConstraintsToCreatureType,
  matchCreatureDraftToCr,
  resolveCreatureLookupConstraints,
  sanitizeCreatureLookupConstraints,
  suggestAttackForCr,
  suggestStatsForCr,
  templateMatchesConstraints,
} from '../../shared/creatureGuide.js';
import { generateJson } from './ai/gateway.js';
import { lookupCreatureAI } from './creatures/gemini.js';
import type { CreatureTemplate } from '../../shared/types.js';
import { config } from './config.js';
import { createApiRouter } from './routes.js';
import type { IOServer } from './connections.js';

vi.mock('./ai/gateway.js', () => ({
  aiAvailable: () => true,
  generateJson: vi.fn(),
  detectGpuVramBytes: async () => 0,
  listOllamaModelDetails: async () => [],
}));

describe('creature lookup constraints', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('preserves DM CR, size, type, and subtype unless explicitly contradicted by the title', () => {
    expect(
      resolveCreatureLookupConstraints('Ashblade Sentinel', {
        level: 5,
        size: 'Large',
        creatureType: 'undead',
        subtype: 'elf',
      }),
    ).toEqual({
      level: 5,
      size: 'Large',
      creatureType: 'undead',
      subtype: 'elf',
    });

    // Explicit title terms override conflicting dropdown choices, while non-conflicting choices stay.
    expect(
      resolveCreatureLookupConstraints('Huge Frost Dragon, CR 10', {
        level: 3,
        size: 'Small',
        creatureType: 'humanoid',
        subtype: 'elf',
      }),
    ).toEqual({
      subtype: 'elf',
    });

    // Explicit race in title overrides conflicting subtype.
    expect(
      resolveCreatureLookupConstraints('Frost Goblin Shaman', {
        level: 4,
        size: 'Medium',
        creatureType: 'humanoid',
        subtype: 'elf',
      }),
    ).toEqual({
      level: 4,
      size: 'Medium',
      creatureType: 'humanoid',
    });

    // Blank/empty constraints stay empty so AI chooses freely.
    expect(sanitizeCreatureLookupConstraints({ level: '', size: '', creatureType: '', subtype: '' })).toBeUndefined();
    expect(applyConstraintsToCreatureType('Small humanoid (goblinoid)', { size: 'Large', creatureType: 'undead' })).toBe(
      'Large undead (goblinoid)',
    );
    expect(templateMatchesConstraints({ level: 0.25, creatureType: 'Small humanoid (goblinoid)' }, { level: 5 })).toBe(
      false,
    );
    expect(
      templateMatchesConstraints(
        { level: 0.25, creatureType: 'Small humanoid (goblinoid)' },
        { level: 0.25, size: 'Small', creatureType: 'humanoid' },
      ),
    ).toBe(true);
  });

  it('expands non-AI CR matching to ability scores and attacks (creating or scaling)', () => {
    // 1) Suggested stats scale with CR and preserve DEX / low-INT beast identity.
    const cr5Beast = suggestStatsForCr(5, { baseType: 'beast' });
    expect(cr5Beast.STR).toBeGreaterThanOrEqual(16);
    expect(cr5Beast.INT).toBeLessThanOrEqual(4);
    const cr10Skirmisher = suggestStatsForCr(10, {
      baseType: 'humanoid',
      currentStats: { STR: 10, DEX: 16, CON: 12, INT: 10, WIS: 12, CHA: 10 },
    });
    expect(cr10Skirmisher.DEX).toBeGreaterThanOrEqual(18);

    // 2) Suggested attacks include Multiattack for CR 3+ and CR-matched hit bonus.
    const cr1Atk = suggestAttackForCr(1, { baseType: 'humanoid' });
    expect(cr1Atk.attackCount).toBe(1);
    expect(cr1Atk.actions).toHaveLength(1);
    expect(cr1Atk.actions[0]!.description).toContain('+3 to hit');

    const cr5Atk = suggestAttackForCr(5, { baseType: 'dragon' });
    expect(cr5Atk.attackCount).toBe(2);
    expect(cr5Atk.actions[0]!.name).toBe('Multiattack');
    expect(cr5Atk.actions[1]!.name).toBe('Bite');
    expect(cr5Atk.actions[1]!.description).toContain('+6 to hit');

    // 3) matchCreatureDraftToCr populates HP, AC, stats, and attacks when empty.
    const emptyMatched = matchCreatureDraftToCr(5, {
      level: undefined,
      maxHp: 32,
      armorClass: 13,
      baseType: 'undead',
      stats: { STR: 12, DEX: 12, CON: 12, INT: 10, WIS: 10, CHA: 10 },
      weapons: [],
      actions: [],
      abilities: [],
      sheetAbilities: [],
    });
    expect(emptyMatched.maxHp).toBe(138);
    expect(emptyMatched.armorClass).toBe(15);
    expect(emptyMatched.stats.STR).toBeGreaterThanOrEqual(16);
    expect(emptyMatched.actions.length).toBeGreaterThanOrEqual(2);
    expect(emptyMatched.actions[1]!.description).toContain('+6 to hit');

    // 4) matchCreatureDraftToCr scales existing weapons/actions when transitioning CR.
    const scaled = matchCreatureDraftToCr(8, {
      level: 1,
      maxHp: 32,
      armorClass: 13,
      baseType: 'humanoid',
      stats: { STR: 14, DEX: 12, CON: 12, INT: 10, WIS: 10, CHA: 10 },
      weapons: [{ name: 'Longsword', kind: 'melee', damage: '1d8+2', attackBonus: 4 }],
      actions: [{ name: 'Frost Wave', description: 'DC 13 CON save, 2d6 cold damage.' }],
      abilities: [],
      sheetAbilities: [],
    });
    expect(scaled.maxHp).toBe(183);
    expect(scaled.armorClass).toBe(16);
    expect(scaled.weapons[0]!.attackBonus).toBeGreaterThan(4);
    expect(scaled.actions[0]!.description).toContain('DC 16');
  });

  it('injects CR benchmarks and DM constraints into the AI prompt and rescales if the model drifts', async () => {
    vi.mocked(generateJson).mockResolvedValueOnce(
      JSON.stringify({
        name: 'Ashblade Sentinel',
        creatureType: 'Medium humanoid',
        level: 1,
        maxHp: 22,
        armorClass: 13,
        speed: '30 ft.',
        stats: { STR: 14, DEX: 12, CON: 12, INT: 10, WIS: 10, CHA: 10 },
        resistances: [],
        weaknesses: [],
        weapons: [{ name: 'Longsword', kind: 'melee', damage: '1d8+2', attackBonus: 4 }],
        actions: [],
        abilities: [],
        sheetAbilities: [],
      }),
    );

    const result = await lookupCreatureAI('Ashblade Sentinel', undefined, {
      level: 5,
      size: 'Large',
      creatureType: 'undead',
      subtype: 'elf',
    });

    expect(result).not.toBeNull();
    // Prompt sent to Gemini includes CR 5 DMG HP/AC/attack/DPR guidance and DM size/type/race choices.
    const sentPrompt = vi.mocked(generateJson).mock.calls[0]?.[0] ?? '';
    expect(sentPrompt).toContain('CR 5');
    expect(sentPrompt).toContain('131–145');
    expect(sentPrompt).toContain('armorClass around 15');
    expect(sentPrompt).toContain('attackBonus around +6');
    expect(sentPrompt).toContain('Size: MUST be Large');
    expect(sentPrompt).toContain('Creature type: MUST be undead');
    expect(sentPrompt).toContain('Race / subtype: MUST be "elf"');

    // Even though the mocked LLM drifted to CR 1 / Medium humanoid, post-processing enforces
    // DM constraints and scales HP, AC, and attacks up to CR 5.
    expect(result!.level).toBe(5);
    expect(result!.creatureType).toBe('Large undead (elf)');
    expect(result!.maxHp).toBeGreaterThan(30);
    expect(result!.armorClass).toBeGreaterThan(13);
    expect(result!.weapons?.[0]?.attackBonus).toBeGreaterThan(4);
  });

  describe('POST /api/creatures/lookup with constraints', () => {
    let server: Server;
    let baseUrl: string;

    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      app.use('/api', createApiRouter({} as IOServer));
      server = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const { port } = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${port}`;
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('uses AI (not plain CR 1/4 SRD Goblin) when DM sets CR 5 Large undead, and falls back to scaled SRD if AI fails', async () => {
      // 1) Without constraints, SRD Goblin is returned directly without calling AI.
      const plainRes = await fetch(`${baseUrl}/api/creatures/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-dm-passphrase': config.dmPassphrase },
        body: JSON.stringify({ name: 'Goblin' }),
      });
      expect(plainRes.status).toBe(200);
      const plain = (await plainRes.json()) as CreatureTemplate;
      expect(plain.source).toBe('srd');
      expect(plain.level).toBe(0.25);
      expect(vi.mocked(generateJson)).not.toHaveBeenCalled();

      // 2) With CR 5 + Large + undead constraints, AI is invoked with those constraints.
      vi.mocked(generateJson).mockResolvedValueOnce(
        JSON.stringify({
          name: 'Dread Goblin Warlord',
          creatureType: 'Large undead (goblinoid)',
          level: 5,
          maxHp: 136,
          armorClass: 15,
          speed: '30 ft.',
          stats: { STR: 18, DEX: 14, CON: 16, INT: 10, WIS: 12, CHA: 10 },
          resistances: ['necrotic'],
          weaknesses: [],
          weapons: [{ name: 'Greatcleaver', kind: 'melee', damage: '2d8+4', attackBonus: 6 }],
          actions: [],
          abilities: [],
          sheetAbilities: [],
        }),
      );
      const aiRes = await fetch(`${baseUrl}/api/creatures/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-dm-passphrase': config.dmPassphrase },
        body: JSON.stringify({
          name: 'Goblin',
          constraints: { level: 5, size: 'Large', creatureType: 'undead' },
        }),
      });
      expect(aiRes.status).toBe(200);
      const aiCreature = (await aiRes.json()) as CreatureTemplate;
      expect(aiCreature.source).toBe('gemini');
      expect(aiCreature.level).toBe(5);
      expect(aiCreature.creatureType).toBe('Large undead (goblinoid)');
      expect(aiCreature.maxHp).toBe(136);
      expect(aiCreature.armorClass).toBe(15);
      expect(vi.mocked(generateJson)).toHaveBeenCalledTimes(1);

      // 3) If AI fails/unavailable for a constrained SRD name, falls back to CR-scaled & constraint-adjusted SRD.
      vi.mocked(generateJson).mockResolvedValueOnce(null);
      const fallbackRes = await fetch(`${baseUrl}/api/creatures/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-dm-passphrase': config.dmPassphrase },
        body: JSON.stringify({
          name: 'Goblin',
          constraints: { level: 5, size: 'Large', creatureType: 'undead' },
        }),
      });
      expect(fallbackRes.status).toBe(200);
      const fallback = (await fallbackRes.json()) as CreatureTemplate;
      expect(fallback.level).toBe(5);
      expect(fallback.creatureType).toBe('Large undead (goblinoid)');
      expect(fallback.maxHp).toBeGreaterThan(plain.maxHp);
      expect(fallback.armorClass).toBeGreaterThanOrEqual(plain.armorClass);
    });
  });
});
