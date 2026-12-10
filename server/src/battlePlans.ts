import { Router, type Request, type Response } from 'express';
import { readBattleDraft, type BattleDraft, type SavedBattle } from '../../shared/battlePlanner.js';
import { collectMapBattleGroups, type NeutralBattleRole } from '../../shared/battleGroups.js';
import { validCR } from '../../shared/creatureScaling.js';
import type { BattleAdvice } from '../../shared/battleAdvice.js';
import { allSrd } from './creatures/srd.js';
import { getLibraryCreature, searchLibraryCreatures } from './library.js';
import { battleAdviceOptions, MAX_ADVICE_OPTIONS, rankBattleAdvice } from './battleAdvice.js';
import { prepareBattlePlacement } from './battlePlacement.js';
import { applyMapCr, mapScaleContext, mapScaleTargets } from './battleMapScaling.js';
import { db, newId } from './db.js';
import { getMap, getSessionByCode, listCharacters, listMonsters, listMonsterTemplates, listTokens } from './sessions.js';

type BattleRow = { id: string; draft: string; revision: number };
const isNeutralRole = (value: unknown): value is NeutralBattleRole => value === 'exclude' || value === 'enemies' || value === 'allies';
const MAX_SAVED_BATTLES = 50;
const list = db.prepare('SELECT id, draft, revision FROM battle_plans WHERE session_id = ? ORDER BY updated_at DESC, id');
const count = db.prepare('SELECT COUNT(*) AS total FROM battle_plans WHERE session_id = ?');
const insert = db.prepare('INSERT INTO battle_plans(id, session_id, draft, updated_at) VALUES (?, ?, ?, ?)');
const update = db.prepare('UPDATE battle_plans SET draft = ?, revision = revision + 1, updated_at = ? WHERE session_id = ? AND id = ? AND revision = ?');
const remove = db.prepare('DELETE FROM battle_plans WHERE session_id = ? AND id = ? AND revision = ?');

/** JSON is rebuilt from allowed planning fields, including when importing a backup. */
export function readStoredBattleDraft(json: unknown): BattleDraft | null {
  if (typeof json !== 'string') return null;
  try { return readBattleDraft(JSON.parse(json)); } catch { return null; }
}

function readMapBattle(mapId: string, draft: BattleDraft, neutralRole: NeutralBattleRole,
  characters: ReturnType<typeof listCharacters>, monsters: ReturnType<typeof listMonsters>, monsterTemplates: ReturnType<typeof listMonsterTemplates>) {
  const { roster: { enemies, allies, partyIds, omitted }, enemyMembers } = collectMapBattleGroups({
    tokens: listTokens(mapId), monsters, monsterTemplates, characters,
  }, neutralRole);
  const roster = { enemies, allies, partyIds: partyIds.length ? partyIds : draft.partyIds };
  const party = characters.filter(character => roster.partyIds.includes(character.id));
  return { roster, omitted, party, enemyMembers };
}

function mapAdviceContext(mapId: string, draft: BattleDraft, neutralRole: NeutralBattleRole, battle: ReturnType<typeof readMapBattle>) {
  const { roster, party, enemyMembers } = battle;
  return mapScaleContext(mapId, enemyMembers, [draft.target, neutralRole, roster,
    party.map(({ id, name, level, curHp, maxHp, tempHp, armorClass }) => [id, name, level, curHp, maxHp, tempHp, armorClass])]);
}

export function createBattlePlanRouter(requireDm: (req: Request, res: Response) => boolean, campaignChanged?: (sessionId: string) => void) {
  const router = Router({ mergeParams: true });
  router.use((req, res, next) => {
    if (!requireDm(req, res)) return;
    const code = req.params.code;
    const session = typeof code === 'string' ? getSessionByCode(code) : null;
    if (!session) { res.status(404).json({ error: 'Campaign not found.' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.locals.battlePlanSession = session.id;
    next();
  });

  router.get('/', (_req, res) => {
    const plans = (list.all(res.locals.battlePlanSession) as BattleRow[]).flatMap(({ id, draft, revision }): SavedBattle[] => {
      const plan = readStoredBattleDraft(draft);
      return plan ? [{ ...plan, id, revision }] : [];
    });
    res.json(plans);
  });

  router.post('/suggest', async (req, res) => {
    const { source, mapId, neutralRole = 'exclude', adjustment = 'any' } = req.body ?? {};
    const draft = readBattleDraft(req.body?.draft);
    if (!draft || (source !== 'map' && source !== 'draft') || (mapId != null && typeof mapId !== 'string') ||
      !isNeutralRole(neutralRole) ||
      (adjustment !== 'any' && adjustment !== 'cr')) {
      return res.status(400).json({ error: 'Choose a valid roster with a target difficulty.' });
    }
    const sessionId = res.locals.battlePlanSession;
    const map = mapId ? getMap(mapId) : null;
    if ((mapId || source === 'map') && (!map || map.sessionId !== sessionId)) return res.status(404).json({ error: 'Campaign map not found.' });
    const characters = listCharacters(sessionId);
    const monsterTemplates = listMonsterTemplates(sessionId);
    const monsters = listMonsters(sessionId);
    const battle = source === 'map' && map ? readMapBattle(map.id, draft, neutralRole, characters, monsters, monsterTemplates) : null;
    if (battle?.omitted) return res.status(422).json({ error: 'This map has too many distinct creature groups. Import the roster and narrow it to this fight first.' });
    const mapRoster = battle?.roster;
    const plan = mapRoster ? { ...draft, ...mapRoster } : draft;
    const party = characters.filter(character => plan.partyIds.includes(character.id));
    if (!party.length && !plan.allies.some(ally => ally.allyLevel)) return res.status(422).json({ error: 'Select the participating PCs or add a fighting ally first.' });
    if (plan.enemies.some(enemy => enemy.cr === null)) return res.status(422).json({ error: 'Set the missing enemy challenge ratings in the draft before getting suggestions.' });
    const libraryMatches = Array.from(new Set(plan.enemies.map(group => group.name))).flatMap(name => getLibraryCreature(name) ?? []);
    const catalog = [...monsterTemplates, ...libraryMatches, ...(adjustment === 'any' ? searchLibraryCreatures('', 500) : []), ...allSrd()];
    const { base, options, targetXp } = battleAdviceOptions(plan, party, catalog, adjustment, monsters, battle?.enemyMembers);
    const mapContext = battle && map && options.some(option => option.crChange) ? mapAdviceContext(map.id, draft, neutralRole, battle) : null;
    if (mapContext) {
      for (const option of options) {
        if (!option.crChange) continue;
        const targets = mapScaleTargets(option.crChange, mapContext);
        if (targets.length) option.mapApplication = { creatureNames: targets.map(monster => monster.name) };
      }
    }
    const disconnected = new AbortController();
    res.once('close', () => disconnected.abort());
    const signal = AbortSignal.any([AbortSignal.timeout(45000), disconnected.signal]);
    const ranked = await rankBattleAdvice(options, plan, party, map, signal);
    if (disconnected.signal.aborted) return;
    const selected = (ranked ?? options).slice(0, MAX_ADVICE_OPTIONS);
    const isTargetCr = (option: BattleAdvice['options'][number]) => option.crChange && option.rating === plan.target;
    const isApplicable = (option: BattleAdvice['options'][number]) => isTargetCr(option) && option.mapApplication;
    const crOption = options.find(isApplicable) ?? options.find(isTargetCr);
    if (crOption && !selected.some(crOption.mapApplication ? isApplicable : isTargetCr)) {
      selected[Math.min(selected.length, MAX_ADVICE_OPTIONS - 1)] = crOption;
    }
    const result: BattleAdvice = { source, ...(map ? { mapName: map.name } : {}), aiUsed: !!ranked,
      currentXp: base.enemyXp, targetXp, options: selected, ...(mapRoster ? { mapRoster } : {}),
      ...(mapContext ? { mapRevision: mapContext.revision } : {}) };
    return res.json(result);
  });

  router.post('/apply-map-cr', (req, res) => {
    const { mapId, mapRevision, neutralRole = 'exclude', groupIndex, count, cr } = req.body ?? {};
    const draft = readBattleDraft(req.body?.draft);
    if (!draft || typeof mapId !== 'string' || typeof mapRevision !== 'string' || !isNeutralRole(neutralRole) ||
      !Number.isInteger(groupIndex) || !Number.isInteger(count) || !validCR(cr)) {
      return res.status(400).json({ error: 'Choose a valid CR suggestion for a campaign map.' });
    }
    const sessionId = res.locals.battlePlanSession;
    const map = getMap(mapId);
    if (!map || map.sessionId !== sessionId) return res.status(404).json({ error: 'Campaign map not found.' });

    const monsters = listMonsters(sessionId);
    const battle = readMapBattle(map.id, draft, neutralRole, listCharacters(sessionId), monsters, listMonsterTemplates(sessionId));
    const context = mapAdviceContext(map.id, draft, neutralRole, battle);
    if (battle.omitted || context.revision !== mapRevision) {
      return res.status(409).json({ error: 'The map roster or party changed. Run the suggestions again.' });
    }
    const { options } = battleAdviceOptions({ ...draft, ...battle.roster }, battle.party, [], 'cr', monsters, battle.enemyMembers);
    const option = options.find(({ crChange }) => crChange &&
      crChange.groupIndex === groupIndex && crChange.count === count && crChange.after.cr === cr);
    const targets = option?.crChange ? mapScaleTargets(option.crChange, context) : [];
    if (!targets.length) return res.status(409).json({ error: 'These creatures can no longer be scaled together on this map. Run the suggestions again.' });

    applyMapCr(targets, cr);
    campaignChanged?.(sessionId);
    return res.json({ changed: targets.length });
  });

  router.post('/prepare-creature', (req, res) => {
    const { group, side, mapId, neutralRole = 'exclude' } = (req.body ?? {}) as Record<string, unknown>;
    if ((side !== 'enemies' && side !== 'allies') || (mapId !== undefined && (typeof mapId !== 'string' || !mapId)) ||
      (neutralRole !== 'exclude' && neutralRole !== 'enemies' && neutralRole !== 'allies')) {
      return res.status(400).json({ error: 'Choose a valid battle creature group and map.' });
    }
    // Placement needs a creature's combat profile and count. The planner's
    // effective ally level has no effect on the actual spawned stat block.
    const draft = readBattleDraft({ name: 'Placement', partyIds: [], target: 'Moderate', enemies: [group], allies: [] });
    if (!draft) return res.status(400).json({ error: 'Check the creature name, count, and CR.' });
    const sessionId = res.locals.battlePlanSession;
    const placement = prepareBattlePlacement(sessionId, draft.enemies[0], side, mapId, neutralRole);
    if ('error' in placement) return res.status(placement.status).json({ error: placement.error });
    if (placement.created) campaignChanged?.(sessionId);
    return res.json(placement);
  });

  router.post('/', (req, res) => {
    const draft = readBattleDraft(req.body);
    if (!draft) return res.status(400).json({ error: 'Check the plan name, challenge ratings and quantities.' });
    const sessionId = res.locals.battlePlanSession;
    const plan = db.transaction((): SavedBattle | null => {
      if ((count.get(sessionId) as { total: number }).total >= MAX_SAVED_BATTLES) return null;
      const id = newId();
      insert.run(id, sessionId, JSON.stringify(draft), Date.now());
      return { ...draft, id, revision: 1 };
    })();
    if (!plan) return res.status(409).json({ error: 'This campaign already has 50 saved battles.' });
    return res.status(201).json(plan);
  });

  router.put('/:id', (req, res) => {
    const draft = readBattleDraft(req.body);
    const revision = req.body?.revision;
    if (!draft || !Number.isSafeInteger(revision) || revision < 1) return res.status(400).json({ error: 'Check the plan name, challenge ratings and quantities.' });
    const id = req.params.id;
    if (!update.run(JSON.stringify(draft), Date.now(), res.locals.battlePlanSession, id, revision).changes) {
      return res.status(409).json({ error: 'This plan changed or was removed. Reopen the planner to load the latest copy.' });
    }
    return res.json({ ...draft, id, revision: revision + 1 });
  });

  router.delete('/:id', (req, res) => {
    const revision = Number(req.query.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) return res.status(400).json({ error: 'Plan revision required.' });
    if (!remove.run(res.locals.battlePlanSession, req.params.id, revision).changes) {
      return res.status(409).json({ error: 'This plan changed or was removed. Reopen the planner to load the latest copy.' });
    }
    return res.sendStatus(204);
  });
  return router;
}
