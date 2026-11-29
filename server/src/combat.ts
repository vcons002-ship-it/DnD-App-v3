import {
  activeStances,
  appendDamageBreakdownRoll,
  applyDamageNoted,
  automatedHoldPerson,
  automatedSingleTargetControl,
  combatLabels,
  consumeAttackerNextAttackEffects,
  damageBreakdownTotal,
  hidesMods,
  noteConcentration,
  resolve,
  rollFaces,
  saveBonus,
  spellApplyTargetError,
  spellAttackDis,
  spellControlTargetError,
  spellTarget,
  stanceBonusAt,
  stanceResistances,
  strFeatureAdv,
  targetGivesAdvantage,
  timedConcentration,
  type DamageBreakdown,
  type PlacedAreaSave,
  type Resolved,
} from './combatHelpers.js';
import {
  areaSaveRequest,
  isConcentrationSpell,
  resolveCheck,
  resolveDeathSave,
  resolveObjectCheck,
  resolveSave,
  resolveSaves,
  resolveSkillRoll,
  resolveTrapDisarm,
  useConsumable,
} from './combatChecks.js';
import { evaluateWeaponRange } from '../../shared/weaponRange.js';
export {
  applyDamageNoted,
  areaSaveRequest,
  isConcentrationSpell,
  noteConcentration,
  resolveCheck,
  resolveDeathSave,
  resolveObjectCheck,
  resolveSave,
  resolveSaves,
  resolveSkillRoll,
  resolveTrapDisarm,
  spellApplyTargetError,
  spellControlTargetError,
  stanceResistances,
  strFeatureAdv,
  timedConcentration,
  useConsumable,
};
import {weaponAttackKind} from '../../shared/weaponImpact.js';
import {matchingDiceTrigger} from '../../shared/diceTriggers.js';
import {partySpell} from '../../shared/partySpells.js';
import {seesInvisible} from '../../shared/invisibleSight.js';
import {breakInvisibility} from './advancedSpells.js';
import { combatSpell } from '../../shared/combatSpells.js';
import { castCombatSpell } from './combatSpellEffects.js';
import {shieldGate,reactionSpent} from './partySpellEffects.js';
import {rollBlessBaneBonus, shieldAcBonus} from '../../shared/spellBuffs.js';
import {linkedSpellProfile,spellKey,type LinkedSpellContext} from '../../shared/linkedSpells.js';
import type {SpellAreaPlacement} from '../../shared/spellAreas.js';
import {resolvePlacedSpell} from './areaSpells.js';
import {spellImpactName} from '../../shared/spellImpact.js';
import {hasLineOfSight} from '../../shared/mapWalls.js';
import {mirrorIntercept,startSpellUse,spellCondition,sorcerousBonus,linkedHit,linkedDamageComplete,mixedSpellDamage,heatMetalDamage,resolveSpellArea,summonSpiritualWeapon,spiritualWeaponPlacementError} from './linkedSpells.js';
import { isCanonicalAidProfile, isCanonicalArmorOfAgathysProfile, isCanonicalBlessOrBaneProfile, isCanonicalHasteProfile } from '../../shared/spellExecution.js';
import {isValidDiceExpression,withDiceMetadata,withDiceSource,usingPhysicalDice} from '../../shared/dice.js';
import {rollSaveBatch} from './saveDiceBatch.js';
import {hasLiveRerollChoice,isLiveCommand,presentLiveCalculation,requestLiveRerollChoice} from './liveRollContext.js';
import {commandInstruction} from '../../shared/commandSpell.js';
import type {AttackOutcome} from '../../shared/combatMath.js';
import {
  detectCritThreshold,
  detectSpellPassiveRules,
  detectWeaponPassiveRules,
  hasActiveDiceRules,
  hasHalflingLucky,
  isSavageAttackerAbility,
  isSimpleAutoCastSpell,
  isStandaloneSavageAttacker,
  matchesCreatureTypes,
  resolveRuleCap,
} from '../../shared/diceRules.js';
import { getSpell } from './spells/srd.js';
import { consumeHitAdvantage } from './hitEffectTurns.js';
import { hitOptions, turnKey } from './hitFeatures.js';
import { castMark, markedDamage } from './marks.js';
import { abilityKey, markSpell, hitFeature } from '../../shared/hitFeatures.js';
import type {
  DiceRulesSpec,
  OrbChain,
  HpDamagePart,
  TriggeredSpellOffer,
  TriggeredSpellPayload,
  WeaponTrigger,
} from '../../shared/types.js';
import { offerRiposte, listRipostes, removeRiposte, RIPOSTE_SPENT } from './reactions.js';
import { isOnHitManeuver } from '../../shared/maneuvers.js';
import {
  faceTokenToward,
  isDeadEntity,
  addRollLog,
  queueSpellImpact,
  applyDamage,
  getCharacter,
  getMonster,
  getRollEntry,
  setRollApply,
  setRollPending,
  setRollSmite,
  setRollTriggeredSpells,
  spendSpellSlot,
  getSessionById,
  getToken,
  getMap,
  listRollLog,
  listTokens,
  setLastAttackRole,
  setResource,
  setSheetAbility,
  setTokensCondition,
  setConcentration,
  endConcentration,
  setCondition,
  setTempHp,
  applyAidBuff,
  applyHarmDebuff,
  clearCondition,
} from './sessions.js';
import { newId } from './db.js';
import {
  damageMultiplier,
  damageParts,
  parseDiceSides,
  rollRuledDamagePool,
  weaponIsMagical,
  type DamageSource,
  profBonusFor,
  rollD20Detail,
  rollSavingThrow,
  rollWeaponAttack,
  weaponAbilityMod,
  type Advantage,
} from '../../shared/combatMath.js';
import {
  attackAdvantage,
  saveAdvantage,
  saveAutoFail,
  autoCritFromConditions,
  evaluateAttackContext,
} from '../../shared/conditionEffects.js';
import { tokensWithin5ft, tokensWithinDistanceFt, tokenDistanceFt } from '../../shared/distance.js';
import { rollDice, rollDicePool, type DiceResult } from '../../shared/dice.js';
import { checkReveal, diceReveal } from '../../shared/rollReveal.js';
import { smiteChoices, smiteDiceTerms, type SmiteChoice } from '../../shared/smite.js';
import { criticalDiceExpression, effectiveSheetAbility, hasActiveCustomEffect, isMultiTargetSpell, spellcastingKeyFor, spellInstanceCount, spellDamageTypeChoices, spellMaxTargets } from '../../shared/spellExecution.js';
import { formatCustomEffectSummary, spellCombatSupport } from '../../shared/spellSupport.js';
import { classLevelFor } from '../../shared/multiclass.js';
import {
  effectiveDice,
  spellAttackBonusDetail,
  spellcastingMod,
  spellSaveDC,
} from '../../shared/spellMath.js';
import { abilityMod, signed, proficiencyBonus } from '../../shared/skills.js';
import {
  type ModSource,
  effectiveStats,
  attackExtra,
} from '../../shared/modifiers.js';
import type {
  AbilityRoll,
  Character,
  ManeuverSpec,
  Monster,
  RollEntry,
  SmiteOpportunity,
  RollReveal,
  SheetAbility,
  SpellCustomEffect,
  Token,
  TokenKind,
  Weapon,
} from '../../shared/types.js';

type LiveWeaponState = {
  at:Token; tt:Token; a:Resolved; t:Resolved; ch:Character|null;
  maneuverRoll?:DiceResult;
  condRoll?: { bonus: number; notes: string[] };
};

function captureAgathysBeforeHit(
  isMeleeAttack: boolean,
  kind: TokenKind,
  refId: string,
  hasAttacker: boolean,
) {
  if (!isMeleeAttack || !hasAttacker) return undefined;
  const e = kind === 'pc' ? getCharacter(refId) : getMonster(refId);
  if (!e || e.tempHp <= 0 || isDeadEntity(kind, e)) return undefined;
  return e.conditions.find((c) => !c.isConcentration && c.combatEffect?.spell === 'Armor of Agathys');
}

function maybeTriggerArmorOfAgathys(
  sessionId: string,
  targetKind: TokenKind,
  targetRefId: string,
  attacker: { kind: TokenKind; refId: string } | undefined,
  isMeleeAttack: boolean,
  agathysBeforeHit: import('../../shared/types.js').Condition | undefined,
): void {
  if (!isMeleeAttack || !attacker || !agathysBeforeHit) return;
  const targetEnt = targetKind === 'pc' ? getCharacter(targetRefId) : getMonster(targetRefId);
  const attackerEnt = attacker.kind === 'pc' ? getCharacter(attacker.refId) : getMonster(attacker.refId);
  if (!targetEnt || !attackerEnt || isDeadEntity(attacker.kind, attackerEnt)) return;
  const rawCold = 5 * Math.max(1, agathysBeforeHit.combatEffect?.castLevel ?? 1);
  const mult = damageMultiplier(
    'cold',
    [
      ...attackerEnt.resistances,
      ...stanceResistances(attacker.kind, attacker.refId),
      ...attackerEnt.conditions.flatMap((c) => (c.isConcentration ? [] : (c.combatEffect?.resistDamageTypes ?? []))),
    ],
    attackerEnt.weaknesses,
    attackerEnt.immunities,
    { magical: true },
  );
  const amount = Math.max(0, Math.floor(rawCold * mult));
  const fxId = newId();
  const hpNote = amount > 0
    ? applyDamageNoted(attacker.kind, attacker.refId, amount, 'cold', { kind: targetKind, refId: targetRefId }, false, fxId, 'Armor of Agathys')
    : undefined;
  if (amount > 0) noteConcentration(sessionId, attacker.kind, attacker.refId, amount);
  addRollLog(sessionId, {
    roller: targetEnt.name,
    label: 'Armor of Agathys',
    expr: `${rawCold} cold`,
    total: amount,
    hpNote,
    hideMods: attacker.kind === 'monster' && getMonster(attacker.refId)?.disposition !== 'friendly',
    detail: `${targetEnt.name}'s Armor of Agathys retaliates against ${attackerEnt.name} for ${amount} Cold damage${amount !== rawCold ? ` (base ${rawCold})` : ''}.`,
  }, fxId);
}
function closePreviousHitOptions(sessionId:string,characterId:string) {
  for(const e of listRollLog(sessionId)) {
    if(e.pending?.attacker.refId===characterId && (e.pending.hitOptions||e.pending.maneuver))
      setRollPending(e.id,{...e.pending,hitOptions:undefined,maneuver:undefined});
    if(e.smite&&!e.smite.used&&e.smite.owner===characterId)
      setRollSmite(e.id,{...e.smite,used:true});
  }
}

function triggerMatchesOutcome(tr: WeaponTrigger, out: Pick<AttackOutcome, 'hit' | 'crit' | 'face' | 'damageMaxHit' | 'damageHasMatch'>): boolean {
  switch (tr.when) {
    case 'on-hit': return out.hit;
    case 'on-crit': return out.hit && out.crit;
    case 'on-nat-20': return out.hit && out.face === 20;
    case 'on-d20-at-least': return out.hit && out.face >= (tr.d20Threshold ?? 19);
    case 'on-damage-max': return out.hit && !!out.damageMaxHit;
    case 'on-damage-match': return out.hit && !!out.damageHasMatch;
    case 'on-miss': return !out.hit;
    default: return false;
  }
}

function resolveTriggerSpellAbility(
  attacker: Character | Monster | null | undefined,
  trigSpell: NonNullable<WeaponTrigger['castSpell']>,
  triggerId: string,
): SheetAbility | null {
  const wanted = trigSpell.spellName.trim().toLowerCase();
  const sheetMatch = attacker?.sheetAbilities.find(
    (ab) => (trigSpell.abilityId && ab.id === trigSpell.abilityId) || ab.name.trim().toLowerCase() === wanted,
  );
  if (sheetMatch) return sheetMatch;
  const srd = getSpell(trigSpell.spellName);
  if (!srd) return null;
  return { ...srd, id: `trig:${triggerId}`, source: 'srd' };
}

function executePostHitWeaponTriggers(
  sessionId: string,
  roller: string,
  targetRollId: string,
  attackerRef: { kind: TokenKind; refId: string },
  targetRef: { kind: TokenKind; refId: string },
  deferred: NonNullable<import('../../shared/types.js').PendingDamage['deferredTriggers']>,
): void {
  const atkEnt = attackerRef.kind === 'pc' ? getCharacter(attackerRef.refId) : getMonster(attackerRef.refId);
  const tgtEnt = targetRef.kind === 'pc' ? getCharacter(targetRef.refId) : getMonster(targetRef.refId);
  const atkName = atkEnt?.name ?? roller;
  const tgtName = tgtEnt?.name ?? 'target';

  if (atkEnt) {
    for (const h of deferred.heals ?? []) {
      const hRoll = withDiceMetadata(
        { label: `${h.name} — ${h.mode === 'temporary' ? 'Temp HP' : 'Healing'}` },
        () => rollDice(h.dice),
      );
      if (!hRoll) continue;
      const val = Math.max(0, hRoll.total);
      const hid = newId();
      if (h.mode === 'temporary') {
        const before = atkEnt.tempHp ?? 0;
        const after = Math.max(before, val);
        setTempHp(attackerRef.kind, attackerRef.refId, after);
        addRollLog(sessionId, {
          roller,
          label: h.name,
          expr: h.dice,
          total: val,
          detail: `${atkName} (${h.name}): +${val} temp HP [${hRoll.rolls.join(',')}] (${before}→${after}).`,
          reveal: {
            ...diceReveal(roller, hRoll, `${h.name} — Temporary HP`),
            attacker: atkName,
            target: atkName,
            damage: val,
            temporaryHp: Math.max(0, after - before),
          },
        }, hid);
      } else {
        const hpNote = val > 0 ? applyDamageNoted(attackerRef.kind, attackerRef.refId, -val, undefined, undefined, false, hid, h.name) : undefined;
        addRollLog(sessionId, {
          roller,
          label: h.name,
          expr: h.dice,
          total: val,
          hpNote,
          detail: `${atkName} (${h.name}): regains ${val} HP [${hRoll.rolls.join(',')}].`,
          reveal: {
            ...diceReveal(roller, hRoll, `${h.name} — Healing`),
            attacker: atkName,
            target: atkName,
            damage: val,
            healing: val,
          },
        }, hid);
      }
    }
  }

  const tgtTok = getToken(deferred.targetTokenId);
  for (const fx of deferred.effects ?? []) {
    const isSelf = fx.effect.target === 'self';
    if (isSelf) {
      if (!atkEnt) continue;
    } else if (!tgtEnt || !hasLivingBody(targetRef.kind, tgtEnt)) {
      continue;
    }
    const dest = isSelf ? attackerRef : targetRef;
    const destName = isSelf ? atkName : tgtName;
    let applyNow = true;
    let saveLine = '';
    let saveReveal: RollReveal | undefined;
    if (fx.save && !isSelf) {
      const r = tgtTok ? resolve(tgtTok) : null;
      const ab = fx.save.toUpperCase();
      const c = r?.c ?? { stats: effectiveStats(tgtEnt!).scores, level: tgtEnt!.level, isMonster: targetRef.kind === 'monster' };
      const labels = r?.conditionLabels ?? tgtEnt!.conditions.map((x) => x.label);
      const autoFail = saveAutoFail(labels, ab);
      if (autoFail) {
        applyNow = true;
        saveLine = `auto-failed (${autoFail}) vs DC ${fx.dc} ${ab}`;
        saveReveal = {
          kind: 'check',
          attacker: tgtName,
          title: `${fx.name} — ${ab} Saving Throw`,
          outcome: 'fail',
          autoFailReason: autoFail,
          effectOutcome: `${fx.name}: suffers ${fx.effect.conditionLabel || 'effect'}.`,
        };
      } else {
        const prof = tgtEnt!.saveProficiencies.some((s) => s.trim().toUpperCase() === ab);
        const adv = saveAdvantage(labels, ab, undefined, strFeatureAdv(targetRef.kind, targetRef.refId, ab));
        const sb = r ? saveBonus(r, ab) : { add: 0, note: '' };
        const cond = rollBlessBaneBonus(tgtEnt!, 'save');
        const extra = sb.add + cond.bonus;
        const [out] = rollSaveBatch(
          [{
            target: tgtTok ?? { id: deferred.targetTokenId, kind: targetRef.kind, refId: targetRef.refId } as Token,
            c,
            ability: ab,
            dc: fx.dc,
            mode: adv.state,
            proficient: prof,
            extra,
            autoFail: false,
            passEffect: `${fx.name} resisted.`,
            failEffect: `${fx.name}: suffers ${fx.effect.conditionLabel || 'effect'}.`,
          }],
          `${fx.name} — ${ab} Saving Throw`,
        );
        const total = out.total + extra;
        const passed = total >= fx.dc;
        applyNow = !passed;
        saveLine = `${out.d20Detail}${extra ? ` ${signed(extra)}` : ''} = ${total} vs DC ${fx.dc} ${ab} — ${passed ? 'PASS' : 'FAIL'}`;
        saveReveal = checkReveal({
          who: tgtName,
          title: `${fx.name} — ${ab} Saving Throw`,
          face: out.face,
          total,
          steps: [
            { label: ab, value: out.mod },
            ...(extra ? [{ label: 'bonus', value: extra }] : []),
          ],
          outcome: passed ? 'pass' : 'fail',
        });
      }
    }
    let ceLine = '';
    if (applyNow && hasActiveCustomEffect(fx.effect)) {
      const ce = applyCustomSpellEffectToEntity({
        sessionId,
        casterKind: attackerRef.kind,
        casterId: attackerRef.refId,
        spellName: fx.name,
        castId: newId(),
        concentration: false,
        dc: fx.dc,
        targetKind: dest.kind,
        targetRefId: dest.refId,
        customEffect: fx.effect,
      });
      ceLine = [ce.appliedLabel, ce.curedLabels.length ? `cured ${ce.curedLabels.join(', ')}` : ''].filter(Boolean).join(', ');
    }
    addRollLog(sessionId, {
      roller,
      label: fx.name,
      expr: fx.save ? `${fx.save} DC ${fx.dc}` : fx.name,
      total: fx.dc,
      detail: `${deferred.weaponName} (${fx.name}) → ${destName}: ${saveLine || 'triggered'}${ceLine ? ` · ${ceLine}` : ''}`,
      ...(saveReveal ? { reveal: { ...saveReveal, visibilityTarget: targetRef } } : {}),
      hideMods: hidesMods(dest.kind, dest.refId),
    });
  }

  for (const sp of deferred.autoSpells ?? []) {
    const ab: SheetAbility = sp.dcOverride !== undefined && sp.ability.roll
      ? { ...sp.ability, roll: { ...sp.ability.roll, dc: sp.dcOverride } }
      : sp.ability;
    const tid = sp.targetTokenId;
    if (attackerRef.kind === 'pc') {
      const ch = getCharacter(attackerRef.refId);
      if (ch) {
        resolveAbilityRoll(
          sessionId,
          roller,
          ch,
          ab,
          sp.castLevel ?? ab.level,
          undefined,
          tid,
          sp.damageType,
          undefined,
          undefined,
          undefined,
          { freeCast: true, autoResolveDamage: true, fromTriggeredSpell: true },
        );
      }
    } else {
      const mon = getMonster(attackerRef.refId);
      if (mon) {
        resolveMonsterSheetAbility(
          sessionId,
          roller,
          mon,
          ab,
          sp.castLevel ?? ab.level,
          undefined,
          tid,
          sp.damageType,
          undefined,
          undefined,
          undefined,
          { freeCast: true, autoResolveDamage: true, fromTriggeredSpell: true },
        );
      }
    }
  }

  if (deferred.promptOffers?.length) {
    setRollTriggeredSpells(targetRollId, deferred.promptOffers);
  }
}

function hasLivingBody(kind: TokenKind, ent: Character | Monster): boolean {
  if (kind === 'monster' && (ent as Monster).objectKind) return false;
  return !isDeadEntity(kind, ent);
}

/**
 * Resolve a weapon attack authoritatively: roll to-hit vs the target's AC, roll
 * damage on a hit (auto-applied — the DM can heal back if needed), and log it.
 */
export function resolveAttack(
  sessionId: string,
  roller: string,
  attackerTokenId: string,
  targetTokenId: string,
  weaponIndex: number,
  advantage?: Advantage,
  offhand?: boolean,
  twoHanded?: boolean,
  /** The attacking PLAYER's claimed character — allowed to roll the deferred
   *  damage alongside the DM (they may be attacking with a companion/summon). */
  ownerCharacterId?: string,
  riposteAbilityId?: string,
  liveResume?: {id:string;fixed:AttackOutcome;state?:LiveWeaponState},
  attackOpts?: { fromTriggeredSpell?: boolean },
): boolean {
  const at = liveResume?.state?.at ?? getToken(attackerTokenId);
  const tt = liveResume?.state?.tt ?? getToken(targetTokenId);
  if (!at || !tt) return false;
  if(!liveResume&&!hasLineOfSight(at,tt,getMap(at.mapId)?.walls))return false;
  const a = liveResume?.state?.a ?? resolve(at);
  const t = liveResume?.state?.t ?? resolve(tt);
  if (!a || !t) return false;
  const weapon = a.weapons[weaponIndex];
  if (!weapon) return false;
  if(!liveResume)faceTokenToward(sessionId,at.id,tt.id);

  // Only PCs carry masteries (and add their ability mod to damage).
  const ch = liveResume?.state ? liveResume.state.ch : at.kind === 'pc' ? getCharacter(at.refId) : null;
  let maneuverRoll:DiceResult|undefined;
  const wtags = (weapon.tags ?? []).map((t) => t.trim().toLowerCase());
  const triggers = (m: NonNullable<SheetAbility['mastery']>) =>
    (m.appliesToTags ?? []).some((t) => wtags.includes(t.trim().toLowerCase()));

  // Pre-scan (before rolling): an active Cleave omits the ability modifier (like
  // an off-hand attack), and FLAT on-hit mastery damage (Great Weapon Master's
  // proficiency bonus, flat homebrew bonuses) is folded INTO the damage roll so
  // it appears in the initial damage number, not as a trailing note.
  let cleaveToDisable: { characterId: string; ability: SheetAbility } | null = null;
  let flatBonus = 0;
  const flatLabels: string[] = [];
  const featureBreakdown: DamageBreakdown = { dice: [], mods: [] };
  for (const ab of ch?.sheetAbilities ?? []) {
    const m = ab.mastery;
    if (ab.type !== 'mastery' || !m?.active || !m.effect || !triggers(m)) continue;
    if (m.effect.cleave && !cleaveToDisable) cleaveToDisable = { characterId: ch!.id, ability: ab };
    if (m.effect.profBonusDamage) {
      flatBonus += profBonusFor(a.c);
      flatLabels.push(m.weaponLabel || ab.name);
      featureBreakdown.mods.push({ label: m.weaponLabel || ab.name, value: profBonusFor(a.c) });
    } else if (m.effect.bonusDamage && /^[+-]?\d+$/.test(m.effect.bonusDamage.trim())) {
      flatBonus += parseInt(m.effect.bonusDamage.trim(), 10);
      flatLabels.push(m.weaponLabel || ab.name);
      featureBreakdown.mods.push({ label: m.weaponLabel || ab.name, value: parseInt(m.effect.bonusDamage.trim(), 10) });
    }
  }
  const noAbilityMod = !!offhand || !!cleaveToDisable;

  // Battle Master: fire at most one active maneuver whose weapon tag matches (or
  // that has no tag) when a Superiority Die is left. Roll the die up front so a
  // Precision-style maneuver (addDieTo 'attack') can add it to the to-hit roll.
  // Damage dice wait for a hit, including pre-armed reach/advantage maneuvers.
  let maneuverFired:
    | { ability: SheetAbility; spec: ManeuverSpec; die: number }
    | null = null;
  let maneuverToHit = 0;
  if (ch) {
    const pool = ch.resources['Superiority Dice'];
    const hasDie = !!pool && pool.used < pool.max;
    const man = ch.sheetAbilities.find(
      (ab) =>
        ab.type === 'maneuver' && !isOnHitManeuver(ab) &&
        (riposteAbilityId ? ab.id === riposteAbilityId : ab.name.trim().toLowerCase() !== 'riposte' && ab.maneuver?.active) &&
        !!ab.maneuver &&
        ((ab.maneuver.appliesToTags ?? []).length === 0 ||
          (ab.maneuver.appliesToTags ?? []).some((tg) => wtags.includes(tg.trim().toLowerCase()))),
    );
    if (man?.maneuver && hasDie) {
      const rolled = man.maneuver.addDieTo==='damage'?null:liveResume?.state?.maneuverRoll ?? rollDice(ch.superiorityDie || 'd8');
      maneuverRoll=rolled??undefined;
      const die = rolled?.total ?? 0;
      maneuverFired = { ability: man, spec: man.maneuver, die };
      if (man.maneuver.addDieTo === 'attack') maneuverToHit = die;
    }
  }

  // Active class-feature stances (Rage, Reckless Attack, Hunter's Mark): a flat
  // damage bonus folds into the damage number (like flat mastery damage), dice
  // damage rolls on a hit below, and a stance can grant advantage on the attack.
  // Stances granting advantage, by name — they join the adv/dis pile as reasons.
  const stanceAdvNames: string[] = [];
  let stanceMagical = false;
  let stanceRerollDamage = false;
  let stanceRerollLabel: string | undefined;
  let stanceExtraCritDie = false;
  let stanceExtraCritLabel: string | undefined;
  let stanceExtraCritExtra = 0;
  const stanceExtraCritLabels: string[] = [];
  const stanceRerollNames: string[] = [];
  const stanceDice: { label: string; dice: string }[] = [];
  const onHitStances: SheetAbility[] = [];
  for (const ab of ch?.sheetAbilities ?? []) {
    const st = ab.stance;
    if (hitFeature(ab) || (markSpell(ab) && ab.mark)) continue;
    if ((ab.type !== 'stance' && !isSavageAttackerAbility(ab)) || !st?.active) continue;
    if (st.appliesTo === 'melee' && weapon.kind !== 'melee') continue;
    if (st.appliesTo === 'ranged' && weapon.kind !== 'ranged') continue;
    // A marking stance (Hunter's Mark) only affects attacks on its marked target.
    if (st.targeted && st.targetId !== targetTokenId) continue;
    if (st.grantsAdvantage) stanceAdvNames.push(ab.name);
    if (st.magicalAttacks) stanceMagical = true;
    // Savage Attacker: when running interactively, offered on the damage tray
    // after Wave 1 settles; fall back to stance toggle only for non-live rolls
    // or compound custom stances.
    if (st.rerollDamageDice && !(hasLiveRerollChoice() && isStandaloneSavageAttacker(ab))) {
      stanceRerollDamage = true;
      stanceRerollLabel ??= ab.name;
      stanceRerollNames.push(ab.name);
    }
    // Savage Attacks / Brutal Critical stances: extra weapon dice on a crit.
    if (st.extraCritDie || (st.extraCritDiceCount ?? 0) > 0) {
      const totalForStance = Math.max(st.extraCritDie ? 1 : 0, st.extraCritDiceCount ?? 0);
      if (!stanceExtraCritDie && totalForStance > 0) {
        stanceExtraCritDie = true;
        stanceExtraCritLabel ??= ab.name;
        for (let k = 1; k < totalForStance; k++) stanceExtraCritLabels.push(ab.name);
        stanceExtraCritExtra += totalForStance - 1;
      } else {
        stanceExtraCritExtra += totalForStance;
        for (let k = 0; k < totalForStance; k++) stanceExtraCritLabels.push(ab.name);
      }
      stanceRerollNames.push(ab.name);
    }
    if (st.onHitSave) onHitStances.push(ab);
    // Level-scaled bonus (Rage +2/+3/+4) where defined, else the plain bonus.
    const featureLevel = ch && (ab.sourceClass || ab.name.trim().toLowerCase() === 'rage')
      ? classLevelFor(ch, ab.sourceClass ?? 'barbarian') : a.c.level;
    const stanceBonus = stanceBonusAt(st, featureLevel);
    if (stanceBonus) {
      if (/d\d/i.test(stanceBonus)) {
        stanceDice.push({ label: ab.name, dice: stanceBonus });
      } else {
        const flat = parseInt(stanceBonus.trim(), 10);
        if (Number.isFinite(flat) && flat !== 0) {
          flatBonus += flat;
          flatLabels.push(ab.name);
          featureBreakdown.mods.push({ label: ab.name, value: flat });
        }
      }
    }
  }

  // Fold the attacker's & target's conditions into the requested adv/dis (5e:
  // any advantage + any disadvantage cancel to a straight roll). A maneuver or an
  // active stance that grants advantage contributes one too.
  // Distance-based mechanics: a prone target gives advantage within 5 ft /
  // disadvantage beyond it, and a paralyzed/unconscious target within 5 ft is an
  // automatic critical hit.
  const within5 = tokensWithin5ft(at, tt, getMap(at.mapId));
  const attackerEntity=at.kind==='pc'?getCharacter(at.refId):getMonster(at.refId),targetEntity=tt.kind==='pc'?getCharacter(tt.refId):getMonster(tt.refId);
  const distance=tokenDistanceFt(at,tt,getMap(at.mapId));
  if(targetEntity&&seesInvisible(targetEntity,distance))a.conditionLabels=a.conditionLabels.filter(v=>v.toLowerCase()!=='invisible');
  if(attackerEntity&&seesInvisible(attackerEntity,distance))t.conditionLabels=t.conditionLabels.filter(v=>v.toLowerCase()!=='invisible');
  const extraReachFt = maneuverFired?.ability.name.trim().toLowerCase() === 'lunging attack' ? 5 : 0;
  const rangeEval = evaluateWeaponRange(weapon, Math.max(0, distance - extraReachFt));
  const disReasons = [
    ...spellAttackDis(a.kind, a.refId),
    ...(rangeEval.disadvantage ? [`long range (${weapon.name})`] : []),
  ];
  const weaponEval = evaluateAttackContext({ attackerConditions: attackerEntity?.conditions ?? [], targetConditions: targetEntity?.conditions ?? [], attackerEntity: attackerEntity ?? undefined, targetEntity: targetEntity ?? undefined, within5ft: within5, distanceFt: distance, manual: advantage, includeAttackerStances: false, extraFeatureAdv: [...(maneuverFired?.spec.grantsAdvantage ? [maneuverFired.ability.name] : []), ...stanceAdvNames], extraFeatureDis: disReasons });
  const autoCrit = autoCritFromConditions(t.conditionLabels, within5);
  // Feature advantage (a maneuver, Reckless Attack) is a named REASON, not a
  // replacement for what the player requested: a requested disadvantage now
  // cancels it to a straight roll instead of silently erasing it.
  const adv = weaponEval.adv ?? attackAdvantage(
    a.conditionLabels,
    t.conditionLabels,
    within5,
    advantage,
    [
      ...(maneuverFired?.spec.grantsAdvantage ? [maneuverFired.ability.name] : []),
      ...stanceAdvNames,
      ...targetGivesAdvantage(t.kind, t.refId),
    ],
    disReasons,
  );

  // Flat attack-roll bonus from the attacker's feats / equipped magic items
  // (the ability mod is already in `a.c.stats`; weapon magicBonus is separate).
  const atkExtra = a.mod ? attackExtra(a.mod) : { total: 0, parts: [] };
  const attackerEnt = a.kind === 'pc' ? getCharacter(a.refId) : getMonster(a.refId);
  const condRoll = liveResume?.state?.condRoll ?? (attackerEnt ? rollBlessBaneBonus(attackerEnt, 'attack') : { bonus: 0, notes: [] });
  const toHitLabel = [
    ...(maneuverToHit ? ['maneuver'] : []),
    ...atkExtra.parts.map((p) => p.source),
    ...condRoll.notes,
  ].join('+');
  const session=getSessionById(sessionId);
  const offeredSmite=ch&&weapon.kind==='melee'&&(!session?.activeTurnTokenId||(session.activeTurnTokenId===at.id&&!ch.sheetAbilities.some(ab=>ab.hitUsedTurn===`bonus:${turnKey(sessionId)}`)))
    ?ch.sheetAbilities.find(ab=>ab.smite&&smiteChoices(ch,ab).length):undefined;
  const offeredManeuvers=ch&&!maneuverFired&&ch.resources['Superiority Dice']?.used<ch.resources['Superiority Dice']?.max
    ?ch.sheetAbilities.filter(ab=>isOnHitManeuver(ab)&&(!ab.maneuver?.appliesToTags?.length||ab.maneuver.appliesToTags.some(tag=>wtags.includes(tag.toLowerCase())))):[];
  const offeredFeatures=ch?hitOptions(sessionId,ch,at,tt,weapon,adv.state):[];
  const shield=!liveResume?shieldGate(sessionId,tt.kind,tt.refId):undefined;
  const waitForDamage=!liveResume&&!!(shield||isLiveCommand()&&(session?.manualDamage||offeredSmite||offeredManeuvers.length||offeredFeatures.length));
  const armedDamageDice=maneuverFired?.spec.addDieTo==='damage'?[ch?.superiorityDie||'d8']:[];
  const mirrorEligible=!liveResume&&!!(t.kind==='pc'?getCharacter(t.refId):getMonster(t.refId))?.conditions.some(c=>c.combatEffect?.duplicates);
  const targetCreatureType = tt.kind === 'monster' ? (getMonster(tt.refId)?.creatureType ?? '') : 'humanoid';
  const luckyD20 = hasHalflingLucky(attackerEnt ?? undefined);
  const critThreshold = detectCritThreshold(attackerEnt ?? undefined, weapon);
  const passiveWeapon = detectWeaponPassiveRules(attackerEnt ?? undefined, weapon, twoHanded);
  // Pre-compute Brutal Critical count without re-adding weapon.diceRules.extraCritWeaponDice
  // (rollRuledDamagePool adds diceRules.extraCritWeaponDice itself).
  const brutalOnlyCount = Math.max(0, passiveWeapon.extraCritWeaponDice - (weapon.diceRules?.extraCritWeaponDice ?? 0));
  const extraCritWeaponDice = stanceExtraCritExtra + brutalOnlyCount;
  const combinedExtraCritLabels = [...stanceExtraCritLabels, ...passiveWeapon.extraCritLabels];
  const candidateDamageTriggers = !attackOpts?.fromTriggeredSpell
    ? (weapon.triggers ?? []).filter((tr) =>
        tr.enabled !== false &&
        tr.extraDamageDice?.trim() &&
        matchesCreatureTypes(targetCreatureType, tr.targetCreatureTypes) &&
        (!liveResume?.fixed || triggerMatchesOutcome(tr, liveResume.fixed)),
      )
    : [];
  const extraPlannedDice = candidateDamageTriggers.flatMap((tr) =>
    parseDiceSides(tr.extraDamageDice!.trim()).flatMap((sides) => {
      const dbl = tr.doubleOnCrit ?? (tr.when === 'on-hit');
      return (!liveResume?.fixed || liveResume.fixed.crit) && dbl
        ? [{ sides, set: 2, critical: false }, { sides, set: 2, critical: true }]
        : [{ sides, set: 2, critical: false }];
    }),
  );
  const currentTurn = session?.activeTurnTokenId ? turnKey(sessionId) : undefined;
  const freshCh = (at.kind === 'pc' ? getCharacter(at.refId) : null) ?? ch;
  const interactiveSavageAbility =
    hasLiveRerollChoice() && freshCh && !weapon.diceRules?.reroll && !stanceRerollDamage
      ? freshCh.sheetAbilities.find((ab) => {
          if (!isSavageAttackerAbility(ab)) return false;
          const appliesTo = ab.stance?.appliesTo ?? 'all';
          if (appliesTo === 'melee' && weapon.kind !== 'melee') return false;
          if (appliesTo === 'ranged' && weapon.kind !== 'ranged') return false;
          if (currentTurn && ab.hitUsedTurn === currentTurn) return false;
          return true;
        })
      : undefined;
  const useInteractiveSavage = Boolean(interactiveSavageAbility);
  const effectiveRerollDamage = stanceRerollDamage || useInteractiveSavage;
  const effectiveRerollLabel = stanceRerollLabel ?? interactiveSavageAbility?.name;
  const savageChoiceKey = `savage-attacker:${liveResume?.id ?? `${attackerTokenId}:${targetTokenId}:${weaponIndex}`}`;
  const savageChooser = useInteractiveSavage
    ? (info: { label: string; rollTotal: number; diceSummary: string }) =>
        requestLiveRerollChoice(savageChoiceKey, info)
    : undefined;
  let out = rollWeaponAttack(a.c, weapon, t.ac, adv.state, {
    attackOnly:waitForDamage||mirrorEligible,
    fixedAttack:liveResume?.fixed,
    twoHanded,
    noAbilityMod,
    bonusDamage: flatBonus || undefined,
    bonusLabel: flatLabels.length ? flatLabels.join('+') : undefined,
    attackRollBonus: ((maneuverToHit || 0) + atkExtra.total + condRoll.bonus) || undefined,
    attackRollBonusLabel: toHitLabel || undefined,
    forceCrit: !!autoCrit, // paralyzed/unconscious target within 5 ft → auto-crit
    rerollDamageDice: effectiveRerollDamage, // Savage Attacker (feat)
    rerollDamageLabel: effectiveRerollLabel,
    interactiveReroll: useInteractiveSavage,
    chooseReroll: savageChooser,
    extraCritDie: stanceExtraCritDie, // Savage Attacks (racial)
    extraCritDieLabel: stanceExtraCritLabel,
    extraCritWeaponDice: extraCritWeaponDice || undefined,
    extraCritLabels: combinedExtraCritLabels.length ? combinedExtraCritLabels : undefined,
    critThreshold,
    halflingLucky: luckyD20,
    diceRules: passiveWeapon.mergedRules,
    extraPlannedDice: extraPlannedDice.length ? extraPlannedDice : undefined,
    advantageReasons: adv.reasons.length ? adv.reasons : undefined,
    advantageState: adv.state ?? 'straight',
  });

  if(!liveResume){
    breakInvisibility(at.kind,at.refId,'making an attack roll');
    consumeAttackerNextAttackEffects(at.kind,at.refId);
  }
  if(out.hit&&!liveResume&&mirrorIntercept(sessionId,at,tt,roller)) {
    consumeHitAdvantage(tt);
    if(ch)closePreviousHitOptions(sessionId,ch.id);
    if(maneuverFired&&ch) {
      const pool=ch.resources['Superiority Dice'];
      if(pool)setResource(ch.id,'resources','Superiority Dice',{used:pool.used+1});
      setSheetAbility('pc',ch.id,{...maneuverFired.ability,maneuver:{...maneuverFired.spec,active:false}});
    }
    setLastAttackRole(a.kind,a.refId,weapon.kind==='ranged'?'ranged':'melee');
    addRollLog(sessionId,{roller,label:'Attack',expr:weapon.name,total:out.attackTotal,
      detail:`${a.name} → ${t.name}: hit intercepted by Mirror Image; a duplicate disappears.`,
      reveal:{kind:'attack',attacker:a.name,target:t.name,d20:out.face,attackTotal:out.attackTotal,toHit:out.toHitSteps,outcome:'hit',effectOutcome:'Mirror Image — duplicate takes the hit; no damage.'}});
    return true;
  }
  if(mirrorEligible&&!waitForDamage&&out.hit)out=rollWeaponAttack(a.c,weapon,t.ac,adv.state,{fixedAttack:out,twoHanded,noAbilityMod,bonusDamage:flatBonus||undefined,bonusLabel:flatLabels.join('+')||undefined,forceCrit:!!autoCrit,rerollDamageDice:effectiveRerollDamage,rerollDamageLabel:effectiveRerollLabel,interactiveReroll:useInteractiveSavage,chooseReroll:savageChooser,extraCritDie:stanceExtraCritDie,extraCritDieLabel:stanceExtraCritLabel,extraCritWeaponDice:extraCritWeaponDice||undefined,extraCritLabels:combinedExtraCritLabels.length?combinedExtraCritLabels:undefined,critThreshold,diceRules:passiveWeapon.mergedRules,extraPlannedDice:extraPlannedDice.length?extraPlannedDice:undefined});
  if (out.hit && out.usedReroll && freshCh && interactiveSavageAbility && currentTurn) {
    setSheetAbility('pc', freshCh.id, { ...interactiveSavageAbility, hitUsedTurn: currentTurn });
  }
  if(waitForDamage && out.hit){
    const id=newId(),smite=offeredSmite,maneuvers=offeredManeuvers,features=offeredFeatures;
    if(ch)closePreviousHitOptions(sessionId,ch.id);
    consumeHitAdvantage(tt);
    addRollLog(sessionId,{roller,label:'Attack',expr:weapon.name,total:out.attackTotal,
      detail:`${a.name} \u2192 ${t.name}: ${out.detailToHit} \u2014 roll damage` + (out.crit && autoCrit ? ` · auto-crit (${autoCrit})` : '') + (adv.reasons.length ? ` · ${adv.state ?? 'straight'}: ${adv.reasons.join(', ')}` : ''),hideMods:hidesMods(at.kind,at.refId),
      reveal:{kind:'attack',d20:out.face,toHit:out.toHitSteps,attackTotal:out.attackTotal,outcome:out.crit?'crit':'hit',attacker:a.name,target:t.name},
      pending:{...(shield?{shield:{...shield,attackTotal:out.attackTotal,natural20:out.face===20}}:{}),target:{kind:t.kind,refId:t.refId,name:t.name},attacker:{kind:a.kind,refId:a.refId},weapon:weapon.name,isMeleeAttack:weapon.kind==='melee',weaponFx:{weaponAttack:{kind:weaponAttackKind(weapon,distance),critical:out.crit},sourcePosition:{mapId:at.mapId,x:at.x,y:at.y}},amount:0,crit:out.crit,dice:[],mods:[],owner:ownerCharacterId,
        live:{kind:'weapon',args:[sessionId,roller,attackerTokenId,targetTokenId,weaponIndex,advantage,offhand,twoHanded,ownerCharacterId,riposteAbilityId],fixed:{out,state:{at,tt,a,t,ch,maneuverRoll,condRoll}}},
        ...(features.length?{hitOptions:{abilityIds:features.map(ab=>ab.id),attackerTokenId,targetTokenId,weaponIndex,turn:turnKey(sessionId),used:[],multiplier:1,rawDamage:0}}:{}),
        ...(maneuvers.length?{maneuver:{abilityIds:maneuvers.map(ab=>ab.id),targetTokenId,rawDamage:0,multiplier:1,minimumAdjustment:0,dc:0}}:{})},
      ...(smite&&ch?{smite:{owner:ch.id,abilityId:smite.id,abilityName:smite.name,target:{kind:t.kind,refId:t.refId,name:t.name,tokenId:tt.id},crit:out.crit}}:{})
    },id);
    if(maneuverFired&&ch) {
      const pool=ch.resources['Superiority Dice'];
      if(pool)setResource(ch.id,'resources','Superiority Dice',{used:pool.used+1});
      setSheetAbility('pc',ch.id,{...maneuverFired.ability,maneuver:{...maneuverFired.spec,active:false}});
    }
    setLastAttackRole(a.kind,a.refId,weapon.kind==='ranged'?'ranged':'melee');
    return true;
  }

  // The existing reveal keeps its aggregate steps (and animation timing). The
  // itemized ledger names each source and retains every rider face for animation.
  const damageBreakdown: DamageBreakdown = {
    dice: [...out.damageDiceSteps, ...(out.hit ? featureBreakdown.dice : [])],
    mods: out.hit
      ? [...(flatBonus ? out.damageModSteps.slice(0, -1) : out.damageModSteps), ...featureBreakdown.mods]
      : [],
  };
  if (out.hit) {
    const minimumAdjustment = out.damage - damageBreakdownTotal(damageBreakdown);
    if (minimumAdjustment) damageBreakdown.mods.push({ label: 'minimum damage', value: minimumAdjustment });
  }

  // Finish the weapon's arithmetic on its own physical throw unless a weapon
  // trigger is about to append bonus dice into this same tray (in which case
  // we hold and present the combined equation once all tray waves have landed).
  const hasSameTrayTriggerDamage = Boolean(
    out.hit &&
    out.usedWeaponTray &&
    out.baseTrayInfo &&
    extraPlannedDice.length > 0 &&
    candidateDamageTriggers.some((tr) => triggerMatchesOutcome(tr, out)),
  );
  let weaponDamagePresented = !!(
    liveResume &&
    out.hit &&
    !hasSameTrayTriggerDamage &&
    presentLiveCalculation(`weapon-damage:${liveResume.id}`, {
      kind: 'damage', attacker: a.name, target: t.name,
      title: `${weapon.name} — Damage Roll`, outcome: out.crit ? 'crit' : 'hit',
      damageDice: out.damageDiceSteps, damageMods: out.damageModSteps,
      damage: out.damage, damageType: weapon.damageType,
    })
  );

  // Outcome-dependent mastery effects: DICE bonus damage on a hit, Graze on a miss.
  let extra = 0;
  if(out.hit&&armedDamageDice.length&&maneuverFired){
    const rolls=withDiceMetadata({
      label:`${maneuverFired.ability.name} — Superiority damage`,
    },()=>rollDicePool([{expr:armedDamageDice[0]},...(out.crit?[{expr:armedDamageDice[0],critical:true}]:[])]));
    rolls.forEach((r,i)=>{if(r){extra+=r.total;appendDamageBreakdownRoll(damageBreakdown,r,`${maneuverFired!.ability.name}${i?' CRIT':''}`);}});
    maneuverFired.die=rolls[0]?.total??0;
  }
  const masteryNotes: string[] = [];
  if (out.hit && autoCrit) masteryNotes.push(`auto-crit (${autoCrit})`);
  const notesRerollNames = [
    ...stanceRerollNames,
    ...(out.usedReroll && interactiveSavageAbility ? [interactiveSavageAbility.name] : []),
  ];
  if (out.hit && (stanceRerollDamage || out.usedReroll || stanceExtraCritDie))
    masteryNotes.push(notesRerollNames.join('+'));
  // Roll a rider's damage dice, DOUBLING them on a crit — RAW: a critical hit
  // doubles ALL of the attack's damage dice, riders (Hunter's Mark, a dice-adding
  // mastery) included, not just the weapon's own dice. Returns 0 for no/zero roll.
  const rollRiderDice = (expr: string, source: string, _trayDetail?: string): number => {
    const critDice=out.crit?damageParts(expr).dice:'';
    const [r,critical]=withDiceMetadata({
      label:`${source} — Damage`,
    },()=>rollDicePool([{expr},...(critDice?[{expr:critDice,critical:true}]:[])]));
    if (!r) return 0;
    appendDamageBreakdownRoll(damageBreakdown, r, source);
    if (r.total <= 0) {
      if (r.total) damageBreakdown.mods.push({ label: `${source} not applied`, value: -r.total });
      return 0;
    }
    // Only the DICE roll again — a rider's flat part ("1d4+1") never doubles.
    if (critical) appendDamageBreakdownRoll(damageBreakdown, critical, `${source} CRIT`);
    const total = r.total + (critical?.total ?? 0);
    if (total <= 0) damageBreakdown.mods.push({ label: `${source} not applied`, value: -total });
    return total;
  };
  for (const ab of ch?.sheetAbilities ?? []) {
    const m = ab.mastery;
    if (ab.type !== 'mastery' || !m?.active || !m.effect || !triggers(m)) continue;
    if (out.hit && m.effect.bonusDamage && /d\d/i.test(m.effect.bonusDamage)) {
      const total = rollRiderDice(m.effect.bonusDamage, ab.name);
      if (total > 0) {
        extra += total;
        masteryNotes.push(`+${total}[${ab.name}]`);
      }
    }
    if (!out.hit && m.effect.grazeOnMiss) {
      const g = Math.max(0, weaponAbilityMod(a.c, weapon));
      if (g > 0) {
        extra += g;
        masteryNotes.push(`+${g}[GRAZE]`);
      }
    }
  }
  // Active stances that add DICE damage (e.g. Hunter's Mark +1d6) roll on a hit
  // and double on a crit.
  if (out.hit) {
    for (const sd of stanceDice) {
      const total = rollRiderDice(sd.dice, sd.label);
      if (total > 0) {
        extra += total;
        masteryNotes.push(`+${total}[${sd.label}]`);
      }
    }
  }

  // Note the ability modifier omitted by Cleave / an off-hand attack.
  if (out.hit && noAbilityMod) {
    const dropped = a.c.isMonster ? 0 : weaponAbilityMod(a.c, weapon);
    const who = cleaveToDisable ? cleaveToDisable.ability.name : 'Off-hand';
    masteryNotes.push(`${who} (no ability modifier${dropped > 0 ? ` −${dropped}` : ''})`);
  }

  // Battle Master maneuver note (the die itself is already folded into the
  // attack/damage above; here we surface what fired and any rider text).
  if (maneuverFired) {
    const { ability, spec, die } = maneuverFired;
    const bits = [`${ability.name} (${ch!.superiorityDie || 'd8'}→${die})`];
    if (spec.grantsAdvantage) bits.push('Advantage');
    if (spec.note) bits.push(spec.note);
    masteryNotes.push(bits.join(': '));
  }

  let applied = (out.hit ? out.damage : 0) + extra;
  // What the attack IS, for overcoming conditional traits: a magical weapon (by
  // flag or bonus) or an active magical-attacks feature beats "nonmagical"
  // resistance; a silvered weapon beats "non-silvered".
  const attackSource: DamageSource = {
    magical: weaponIsMagical(weapon) || stanceMagical,
    silvered: !!weapon.silvered,
  };
  // Apply the target's immunity/resistance/vulnerability to the weapon's type.
  const mult = damageMultiplier(
    weapon.damageType, t.resistances, t.weaknesses, t.immunities, attackSource,
  );
  const weaponRawDamage = applied;
  if (mult !== 1 && applied > 0) {
    const beforeResistance = applied;
    applied = Math.floor(applied * mult);
    const how = mult === 0 ? 'immune' : mult < 1 ? 'resisted' : 'vulnerable';
    if (out.hit) damageBreakdown.mods.push({
      label: `${weapon.damageType || 'weapon'} ${how}`,
      value: applied - beforeResistance,
    });
    masteryNotes.push(
      mult === 0
        ? `immune (${weapon.damageType})`
        : mult < 1 ? `½ resisted (${weapon.damageType})` : `×2 vulnerable (${weapon.damageType})`,
    );
  }
  // Secondary damage rider of a different type (e.g. a flaming sword's fire),
  // resisted on its OWN type. RAW: a crit doubles ALL of the attack's damage
  // dice, so it goes through `rollRiderDice` like every other rider.
  const hitDamageParts:HpDamagePart[]=[{amount:applied,damageType:weapon.damageType}];
  let extraImmune = false;
  // Typed extra critical dice or matching-dice bonus rolled with the weapon pool.
  const pushTypedBonusPool = (
    pool: { total: number; damageType?: string; steps: typeof out.damageDiceSteps; label?: string } | undefined,
  ) => {
    if (!pool || !out.hit) return;
    const dtype = pool.damageType || weapon.damageType;
    for (const s of pool.steps) damageBreakdown.dice.push(s);
    const tMult = damageMultiplier(dtype, t.resistances, t.weaknesses, t.immunities, attackSource);
    const val = Math.floor(pool.total * tMult);
    if (pool.total > 0 && val !== pool.total) {
      damageBreakdown.mods.push({
        label: `${dtype || 'bonus'} ${tMult === 0 ? 'immune' : tMult < 1 ? 'resisted' : 'vulnerable'}`,
        value: val - pool.total,
      });
    }
    if (dtype?.toLowerCase() !== weapon.damageType?.toLowerCase()) damageBreakdown.mixedTypes = true;
    if (val > 0) {
      applied += val;
      hitDamageParts.push({ amount: val, damageType: dtype });
      masteryNotes.push(`+${val}${dtype ? ` ${dtype}` : ''}${pool.label ? `[${pool.label}]` : ''}`);
    }
  };
  if (out.extraCritTyped) {
    pushTypedBonusPool({ ...out.extraCritTyped, label: out.extraCritTyped.steps[0]?.source });
  }
  if (out.matchingBonus) {
    pushTypedBonusPool({ ...out.matchingBonus, label: out.matchingBonus.label });
  }
  if (out.hit && weapon.extraDamage) {
    const exType = weapon.extraDamageType || 'extra';
    const rolled = rollRiderDice(weapon.extraDamage, `${exType} rider`);
    const exMult = damageMultiplier(
      weapon.extraDamageType, t.resistances, t.weaknesses, t.immunities, attackSource,
    );
    const ex = Math.floor(rolled * exMult);
    if (rolled > 0 && ex !== rolled) {
      damageBreakdown.mods.push({
        label: `${exType} ${exMult === 0 ? 'immune' : exMult < 1 ? 'resisted' : 'vulnerable'}`,
        value: ex - rolled,
      });
    }
    if (rolled > 0 && exMult === 0) {
      extraImmune = true;
      masteryNotes.push(`immune (${exType})`);
    }
    if (ex > 0) {
      applied += ex;
      hitDamageParts.push({amount:ex,damageType:weapon.extraDamageType});
      if (weapon.extraDamageType?.toLowerCase() !== weapon.damageType?.toLowerCase()) {
        damageBreakdown.mixedTypes = true;
      }
      const typeLabel = weapon.extraDamageType ? ` ${weapon.extraDamageType}` : '';
      const exNote = exMult < 1 ? ' (½ resisted)' : exMult > 1 ? ' (×2 vuln)' : '';
      masteryNotes.push(`+${ex}${typeLabel}${exNote}`);
    }
  }
  if (out.hit) {
    const mark=markedDamage(at.kind,at.refId,tt,out.crit);
    applied+=mark.amount; hitDamageParts.push(...mark.parts);
    out.damageDiceSteps.push(...mark.dice);
    damageBreakdown.dice.push(...mark.dice); damageBreakdown.mods.push(...mark.mods);
    if(mark.dice.length) damageBreakdown.mixedTypes=true;
  }

  // Evaluate conditional weapon triggers (`weapon.triggers`): extra damage rolls now
  // (using the continuous tray when planned), while healing / saves / spell casts wait
  // for damage commit via `deferredTriggers` or run right after addRollLog below.
  const firedTriggers = !attackOpts?.fromTriggeredSpell
    ? (weapon.triggers ?? []).filter(
        (tr) =>
          tr.enabled !== false &&
          triggerMatchesOutcome(tr, out) &&
          matchesCreatureTypes(targetCreatureType, tr.targetCreatureTypes),
      )
    : [];
  const trigHeals: NonNullable<NonNullable<import('../../shared/types.js').PendingDamage['deferredTriggers']>['heals']> = [];
  const trigEffects: NonNullable<NonNullable<import('../../shared/types.js').PendingDamage['deferredTriggers']>['effects']> = [];
  const trigAutoSpells: NonNullable<NonNullable<import('../../shared/types.js').PendingDamage['deferredTriggers']>['autoSpells']> = [];
  const trigPromptOffers: TriggeredSpellOffer[] = [];
  let triggerUsedTrayDice = 0;

  for (let trIdx = 0; trIdx < firedTriggers.length; trIdx++) {
    const tr = firedTriggers[trIdx];
    if (tr.extraDamageDice?.trim()) {
      const expr = tr.extraDamageDice.trim();
      const exType = tr.extraDamageType || weapon.damageType;
      const dbl = out.crit && (tr.doubleOnCrit ?? (tr.when === 'on-hit'));
      const critExpr = dbl ? damageParts(expr).dice : '';
      const terms = [{ expr }, ...(critExpr ? [{ expr: critExpr, critical: true }] : [])];
      const trigSides = terms.flatMap((tm) => parseDiceSides(tm.expr));
      const canJoinWeaponTray = Boolean(
        out.usedWeaponTray &&
        out.baseTrayInfo &&
        candidateDamageTriggers.some((c) => c.id === tr.id) &&
        triggerUsedTrayDice + trigSides.length <= extraPlannedDice.length,
      );
      if (canJoinWeaponTray) triggerUsedTrayDice += trigSides.length;
      const hasMoreTrayTriggers =
        canJoinWeaponTray &&
        firedTriggers.slice(trIdx + 1).some((nextTr) => {
          if (!nextTr.extraDamageDice?.trim()) return false;
          if (!candidateDamageTriggers.some((c) => c.id === nextTr.id)) return false;
          const nDbl = out.crit && (nextTr.doubleOnCrit ?? (nextTr.when === 'on-hit'));
          const nCrit = nDbl ? damageParts(nextTr.extraDamageDice.trim()).dice : '';
          const nLen =
            parseDiceSides(nextTr.extraDamageDice.trim()).length + (nCrit ? parseDiceSides(nCrit).length : 0);
          return triggerUsedTrayDice + nLen <= extraPlannedDice.length;
        });
      const rolls = withDiceMetadata(
        canJoinWeaponTray && out.baseTrayInfo
          ? {
              label: `${tr.name} — ${exType || 'trigger'} damage`,
              weaponTray: {
                ...out.baseTrayInfo,
                phase: 'rider' as const,
                riderLabel: tr.name,
                riderDetail: `+${expr}${critExpr ? ' (crit doubled)' : ''}${exType ? ` ${exType}` : ''}`,
                ...(hasMoreTrayTriggers ? { hasNextWave: true } : {}),
              },
            }
          : {
              label: `${tr.name} — ${exType || 'trigger'} damage`,
            },
        () => rollDicePool(terms),
      );
      const rolledSum = rolls.reduce((s, r) => s + (r?.total ?? 0), 0);
      rolls.forEach((r, idx) => {
        if (r) appendDamageBreakdownRoll(damageBreakdown, r, `${tr.name}${idx > 0 ? ' CRIT' : ''}`);
      });
      const trMult = damageMultiplier(exType, t.resistances, t.weaknesses, t.immunities, attackSource);
      const dealt = Math.floor(rolledSum * trMult);
      if (rolledSum > 0 && dealt !== rolledSum) {
        damageBreakdown.mods.push({
          label: `${tr.name} (${exType || 'damage'} ${trMult === 0 ? 'immune' : trMult < 1 ? 'resisted' : 'vulnerable'})`,
          value: dealt - rolledSum,
        });
      }
      if (exType?.toLowerCase() !== weapon.damageType?.toLowerCase()) damageBreakdown.mixedTypes = true;
      if (dealt > 0) {
        applied += dealt;
        hitDamageParts.push({ amount: dealt, damageType: exType, spell: tr.name });
        masteryNotes.push(`+${dealt}${exType ? ` ${exType}` : ''}[${tr.name}]`);
      } else if (rolledSum > 0 && trMult === 0) {
        masteryNotes.push(`immune (${tr.name})`);
      }
    }
    if (tr.healDice?.trim()) {
      trigHeals.push({ name: tr.name, dice: tr.healDice.trim(), mode: tr.healMode === 'temporary' ? 'temporary' : 'hitPoints' });
    }
    if (tr.effect && (hasActiveCustomEffect(tr.effect) || tr.effectSave)) {
      const defaultDc = 8 + profBonusFor(a.c) + Math.max(abilityMod(effectiveStats(a.c).scores.STR ?? 10), abilityMod(effectiveStats(a.c).scores.DEX ?? 10));
      trigEffects.push({
        name: tr.name,
        effect: tr.effect,
        ...(tr.effectSave ? { save: tr.effectSave } : {}),
        dc: tr.effectDc ?? defaultDc,
      });
    }
    if (tr.castSpell?.spellName?.trim()) {
      const resolvedSp = resolveTriggerSpellAbility(attackerEnt ?? undefined, tr.castSpell, tr.id);
      if (resolvedSp) {
        const lvl = tr.castSpell.castLevel ?? resolvedSp.level;
        const auto =
          tr.castSpell.castMode !== 'prompt' &&
          isSimpleAutoCastSpell(resolvedSp, lvl, tr.castSpell.damageType);
        const destTokId = tr.castSpell.targetMode === 'self' ? at.id : tt.id;
        if (auto) {
          trigAutoSpells.push({
            name: tr.name,
            ability: resolvedSp,
            castLevel: lvl,
            dcOverride: tr.castSpell.dcOverride,
            damageType: tr.castSpell.damageType,
            targetTokenId: destTokId,
          });
        } else {
          trigPromptOffers.push({
            id: newId(),
            sourceName: tr.name,
            weaponName: weapon.name,
            attacker: { kind: a.kind, refId: a.refId, name: a.name, tokenId: at.id },
            target: { kind: t.kind, refId: t.refId, name: t.name, tokenId: tt.id },
            ability: resolvedSp,
            castLevel: lvl,
            dcOverride: tr.castSpell.dcOverride,
            damageType: tr.castSpell.damageType,
            targetMode: tr.castSpell.targetMode ?? 'target',
            ...(ownerCharacterId ? { owner: ownerCharacterId } : a.kind === 'pc' ? { owner: a.refId } : {}),
          });
        }
      }
    }
  }
  const hasDeferredPostTriggers =
    trigHeals.length > 0 || trigEffects.length > 0 || trigAutoSpells.length > 0 || trigPromptOffers.length > 0;
  const deferredTriggersPayload = hasDeferredPostTriggers
    ? {
        attackerTokenId: at.id,
        targetTokenId: tt.id,
        weaponName: weapon.name,
        ...(trigHeals.length ? { heals: trigHeals } : {}),
        ...(trigEffects.length ? { effects: trigEffects } : {}),
        ...(trigAutoSpells.length ? { autoSpells: trigAutoSpells } : {}),
        ...(trigPromptOffers.length ? { promptOffers: trigPromptOffers } : {}),
      }
    : undefined;
  // A hit always deals at least 1 — unless the target is immune to all landed damage.
  const immuneToAll = mult === 0 && applied === 0 && (!weapon.extraDamage || extraImmune);
  if (out.hit && !immuneToAll) applied = Math.max(1, applied);
  if (out.hit) {
    const finalAdjustment = applied - damageBreakdownTotal(damageBreakdown);
    if (finalAdjustment) damageBreakdown.mods.push({ label: 'minimum damage', value: finalAdjustment });
  }
  hitDamageParts[0].amount+=applied-hitDamageParts.reduce((sum,p)=>sum+p.amount,0);
  if (liveResume && out.hit && hasSameTrayTriggerDamage && !weaponDamagePresented) {
    weaponDamagePresented = !!presentLiveCalculation(`weapon-damage:${liveResume.id}`, {
      kind: 'damage',
      attacker: a.name,
      target: t.name,
      title: `${weapon.name} — Damage Roll`,
      outcome: out.crit ? 'crit' : 'hit',
      damageDice: damageBreakdown.dice,
      damageMods: damageBreakdown.mods,
      damageBreakdown,
      damage: applied,
      damageType: weapon.damageType,
    });
  }
  // FX type: a fired elemental rider (flaming sword) makes the better burst
  // than the base physical type; otherwise the weapon's own type.
  const fxType =
    out.hit && weapon.extraDamage && weapon.extraDamageType
      ? weapon.extraDamageType
      : weapon.damageType;
  // Manual damage: on a HIT the number is computed but NOT applied — it's parked
  // on the roll entry and a second click ("Roll damage") plays the dice reveal
  // and takes the HP off. A MISS is unaffected: Graze damage is a flat ability
  // modifier, not a roll, so it still lands with the attack.
  const smiteAbility = out.hit && ch && weapon.kind === 'melee'
    ? ch.sheetAbilities.find((ab) => !!ab.smite)
    : undefined;
  // The player chooses Smite after seeing the hit, but before ANY of this hit's
  // damage lands. Both modes use the same pending hit so death, temporary HP,
  // kill credit and concentration are evaluated once for the combined damage.
  const canSmite = !!(smiteAbility && ch && smiteChoices(ch, smiteAbility).length && (!getSessionById(sessionId)?.activeTurnTokenId || (getSessionById(sessionId)?.activeTurnTokenId===at.id && !ch.sheetAbilities.some(ab=>ab.hitUsedTurn===`bonus:${turnKey(sessionId)}`))));
  const maneuverOptions = out.hit && ch && !maneuverFired &&
    ch.resources['Superiority Dice']?.used < ch.resources['Superiority Dice']?.max
    ? ch.sheetAbilities.filter(ab => isOnHitManeuver(ab) &&
      (!ab.maneuver?.appliesToTags?.length || ab.maneuver.appliesToTags.some(tag => wtags.includes(tag.trim().toLowerCase())))) : [];
  const featureOptions = out.hit && ch ? hitOptions(sessionId,ch,at,tt,weapon,adv.state) : [];
  const deferDamage = !!liveResume || featureOptions.length > 0 || canSmite || maneuverOptions.length > 0 ||
    (!!getSessionById(sessionId)?.manualDamage && out.hit && applied > 0);
  const damageSteps = out.hit && (applied > 0 || featureOptions.length > 0 || canSmite || maneuverOptions.length > 0)
    ? damageBreakdown.mods
    : [];
  if(!liveResume)consumeHitAdvantage(tt);
  const attackRollId = liveResume?.id ?? newId();
  const weaponFx=out.hit?{weaponAttack:{kind:weaponAttackKind(weapon,distance),critical:out.crit},sourcePosition:{mapId:at.mapId,x:at.x,y:at.y}}:undefined;
  const agathysBeforeHit = out.hit && !deferDamage
    ? captureAgathysBeforeHit(weapon.kind === 'melee', t.kind, t.refId, true)
    : undefined;
  let hpNote: RollEntry['hpNote'];
  if (applied > 0 && !deferDamage) {
    hpNote = applyDamageNoted(t.kind, t.refId, applied, fxType, { kind: at.kind, refId: at.refId }, out.crit, attackRollId, [weapon.name,...damageBreakdown.dice.map(d=>d.label)].join(" + "), hitDamageParts,undefined,weaponFx);
    noteConcentration(sessionId, t.kind, t.refId, applied);
  }
  if (out.hit && !deferDamage && agathysBeforeHit) {
    maybeTriggerArmorOfAgathys(sessionId, t.kind, t.refId, { kind: at.kind, refId: at.refId }, weapon.kind === 'melee', agathysBeforeHit);
  }
  // RAW the smite comes IMMEDIATELY after its hit, so this character's new
  // swing closes any earlier smite window they left open.
  if(ch&&!liveResume)closePreviousHitOptions(sessionId,ch.id);
  // 2024 Divine Smite is cast right AFTER a qualifying hit — a melee weapon or
  // an unarmed strike — so the player chooses with hit and crit already known.
  // Record the chance on this hit; it's offered only while a way to cast remains.
  const smiteOpp: SmiteOpportunity | undefined =
    smiteAbility && ch && canSmite
      ? {
          owner: ch.id,
          abilityId: smiteAbility.id,
          abilityName: smiteAbility.name,
          target: { kind: t.kind, refId: t.refId, name: t.name, tokenId: targetTokenId },
          crit: out.crit,
        }
      : undefined;
  addRollLog(sessionId, {
    roller,
    label: 'Attack',
    expr: weapon.name,
    total: out.attackTotal,
    detail:
      `${a.name} → ${t.name}: ${deferDamage ? `${out.detailToHit} — roll damage` : out.detail}` +
      (masteryNotes.length ? ` · ${masteryNotes.join(', ')}` : '') +
      (adv.reasons.length ? ` · ${adv.state ?? 'straight'}: ${adv.reasons.join(', ')}` : ''),
    hpNote,
    reveal: {
      kind: 'attack',
      d20: out.face,
      toHit: out.toHitSteps,
      attackTotal: out.attackTotal,
      outcome: out.fumble ? 'fumble' : out.crit ? 'crit' : out.hit ? 'hit' : 'miss',
      attacker: a.name,
      target: t.name,
      // The damage half of the reveal is held back in manual-damage mode — it
      // plays when the damage is actually rolled.
      ...(out.hit && applied > 0 && !deferDamage
        ? {
            damageDice: damageBreakdown.dice,
            // Reconcile the rolled weapon total with what actually hit HP (riders,
            // mastery dice, resist/vuln) so the count-up lands on the real number.
            damageMods: damageSteps,
            damageBreakdown,
            damage: applied,
            damageType: weapon.damageType,
          }
        : {}),
    },
    hideMods: hidesMods(at.kind, at.refId),
    ...(smiteOpp ? { smite: smiteOpp } : {}),
    ...(deferDamage
      ? {
          pending: {
            target: { kind: t.kind, refId: t.refId, name: t.name },
            attacker: { kind: at.kind, refId: at.refId },
            weapon: weapon.name,
            isMeleeAttack: weapon.kind === 'melee',
            weaponFx,
            amount: applied,
            ...(weaponDamagePresented ? { damagePresented: true } : {}),
            damageParts: hitDamageParts,
            ...(featureOptions.length ? {hitOptions:{abilityIds:featureOptions.map(ab=>ab.id),attackerTokenId:at.id,targetTokenId:tt.id,weaponIndex,turn:turnKey(sessionId),used:[],multiplier:mult,rawDamage:weaponRawDamage}} : {}),
            ...(maneuverOptions.length ? { maneuver: { abilityIds: maneuverOptions.map(ab => ab.id),
              targetTokenId:tt.id,rawDamage: weaponRawDamage, multiplier: mult,
              minimumAdjustment: damageBreakdown.mods.filter(m => m.label === 'minimum damage').reduce((sum, m) => sum + m.value, 0),
              dc: 8 + profBonusFor(a.c) + Math.max(abilityMod(effectiveStats(a.c).scores.STR ?? 10), abilityMod(effectiveStats(a.c).scores.DEX ?? 10)),
            } } : {}),
            ...(fxType ? { damageType: fxType } : {}),
            crit: out.crit,
            dice: damageBreakdown.dice,
            mods: damageSteps,
            damageBreakdown,
            ...(deferredTriggersPayload ? { deferredTriggers: deferredTriggersPayload } : {}),
            ...(ownerCharacterId ? { owner: ownerCharacterId } : {}),
          },
        }
      : {}),
  }, attackRollId);
  if (!deferDamage && deferredTriggersPayload) {
    executePostHitWeaponTriggers(
      sessionId,
      roller,
      attackRollId,
      { kind: a.kind, refId: a.refId },
      { kind: t.kind, refId: t.refId },
      deferredTriggersPayload,
    );
  }
  // The token badge follows the weapon last attacked with.
  setLastAttackRole(a.kind, a.refId, weapon.kind === 'ranged' ? 'ranged' : 'melee');

  // Resolve the fired maneuver: a save rider becomes its own click-to-target
  // entry (on a hit), then spend a die and toggle the maneuver off (one-shot).
  if (maneuverFired && ch) {
    const { ability, spec } = maneuverFired;
    if (spec.save && out.hit) {
      const save = spec.save.ability;
      const dc = 8 + profBonusFor(a.c) + weaponAbilityMod(a.c, weapon);
      const onFailTxt = spec.save.onFail
        ? ` or be ${spec.save.onFail}`
        : spec.note
          ? ` or ${spec.note}`
          : '';
      addRollLog(sessionId, {
        roller,
        label: `${save} save`,
        expr: `DC ${dc}`,
        total: dc,
        detail: `${ability.name}: ${t.name} must make a DC ${dc} ${save} save${onFailTxt}`,
        apply: {
          amount: 0,
          dc,
          save,
          damageType: weapon.damageType,
          onFail: spec.save.onFail,
        },
      });
    }
    if(!liveResume) {
      const pool = getCharacter(ch.id)?.resources['Superiority Dice'];
      if (pool) setResource(ch.id, 'resources', 'Superiority Dice', { used: pool.used + 1 });
      setSheetAbility('pc', ch.id, { ...ability, maneuver: { ...spec, active: false } });
    }
  }

  // Stance on-hit save riders (e.g. Ensnaring Strike): on a hit, log a click-to-
  // target save whose failure applies the rider's condition, then disarm the
  // stance (one-shot — it fires on the next hit, like the spell).
  if (out.hit && ch) {
    for (const ab of onHitStances) {
      const rider = ab.stance!.onHitSave!;
      const dc = 8 + profBonusFor(a.c) + weaponAbilityMod(a.c, weapon);
      addRollLog(sessionId, {
        roller,
        label: `${rider.ability} save`,
        expr: `DC ${dc}`,
        total: dc,
        detail: `${ab.name}: ${t.name} must make a DC ${dc} ${rider.ability} save or be ${rider.onFail}`,
        apply: { amount: 0, dc, save: rider.ability, onFail: rider.onFail },
      });
      setSheetAbility('pc', ch.id, { ...ab, stance: { ...ab.stance!, active: false } });
    }
  }

  // Cleave is a one-shot: disable it after the attack roll (hit or miss).
  if (cleaveToDisable) {
    const ab = cleaveToDisable.ability;
    setSheetAbility('pc', cleaveToDisable.characterId, {
      ...ab,
      mastery: { ...ab.mastery!, active: false },
    });
  }
  if (!out.hit && weapon.kind === 'melee') createRiposteOpportunity(sessionId, tt, at);
  return true;
}

/**
 * The spell-slot level a roll of this ability spends, or null if it spends none.
 * A leveled spell, or a spell-backed stance (Hunter's Mark), spends at the level
 * it's cast (never below its own). So does a non-spell ability whose roll
 * declares a spell level — slot-fuelled by its own text: the legacy "Divine
 * Smite" ability ("expend a spell slot"), which used to roll for free. It is the
 * only such entry, so the rule touches nothing else.
 */
export function castSlotLevel(ability: SheetAbility, castLevel?: number): number | null {
  if (markSpell(ability)) return Math.min(9, Math.max(1, castLevel ?? 1));
  const slotFuelled =
    ability.type !== 'spell' && ability.type !== 'stance' && (ability.roll?.baseLevel ?? 0) >= 1;
  const base = slotFuelled
    ? ability.roll!.baseLevel!
    : (ability.type === 'spell' || ability.type === 'stance') ? ability.level ?? 0 : 0;
  if (base < 1) return null;
  return Math.min(9, Math.max(base, castLevel ?? base));
}

function createRiposteOpportunity(sessionId: string, tt: Token, at: Token): void {
  if (tt.kind !== 'pc') return;
  const defender = getCharacter(tt.refId);
  const riposte = defender?.sheetAbilities.find(ab => ab.type === 'maneuver' && ab.maneuver?.addDieTo === 'damage' && ab.name.trim().toLowerCase() === 'riposte');
  const indices = riposteWeapons(sessionId, tt.id, at.id);
  if (defender && riposte && indices.length) offerRiposte(sessionId, {
    id: newId(), owner: defender.id, defenderTokenId: tt.id, attackerTokenId: at.id,
    abilityId: riposte.id, expiresAt: Date.now() + 30000, weaponIndices: indices,
  });
}

/** A reaction attack must still be possible when its button is clicked. */
function riposteWeapons(sessionId: string, defenderId: string, attackerId: string): number[] {
  const defender = getToken(defenderId), attacker = getToken(attackerId);
  if (!defender || !attacker || defender.kind !== 'pc' || defender.mapId !== attacker.mapId) return [];
  const map = getMap(defender.mapId);
  const ch = getCharacter(defender.refId);
  const foe = resolve(attacker);
  const pool = ch?.resources['Superiority Dice'];
  if (map?.sessionId !== sessionId || getSessionById(sessionId)?.activeMapId !== map.id || !ch || !foe || ch.curHp <= 0 || isDeadEntity(attacker.kind, (attacker.kind === 'pc' ? getCharacter(attacker.refId) : getMonster(attacker.refId))!) ||
      !pool || pool.used >= pool.max || reactionSpent(ch.conditions)) return [];
  const tags = ch.sheetAbilities.find(a => a.name.trim().toLowerCase() === 'riposte')?.maneuver?.appliesToTags;
  return ch.weapons.flatMap((weapon, index) => {
    if (tags?.length && !tags.some(t => weapon.tags?.some(w => w.trim().toLowerCase() === t.trim().toLowerCase()))) return [];
    const reach = Number(/(\d+)/.exec(weapon.range ?? '')?.[1]) || (weapon.tags?.some(t => t.toLowerCase() === 'reach') ? 10 : 5);
    return weapon.kind === 'melee' && tokensWithinDistanceFt(defender, attacker, reach, map) ? [index] : [];
  });
}

export function resolveRiposte(sessionId: string, roller: string, id: string, weaponIndex?: number, pass = false): {ok: true} | {ok: false; reason: string} {
  const offer = listRipostes(sessionId).find(o => o.id === id);
  if (!offer) return {ok: false, reason: 'That Riposte opportunity has expired.'};
  if (pass) { removeRiposte(id); return {ok: true}; }
  const ch = getCharacter(offer.owner);
  const ability = ch?.sheetAbilities.find(a => a.id === offer.abilityId && a.type === 'maneuver' && a.name.trim().toLowerCase() === 'riposte' && a.maneuver);
  if (!ch || !ability || !Number.isInteger(weaponIndex) || !riposteWeapons(sessionId, offer.defenderTokenId, offer.attackerTokenId).includes(weaponIndex!))
    return {ok: false, reason: 'Riposte is no longer available: check your weapon reach, reaction and Superiority Dice.'};
  removeRiposte(id);
  setCondition('pc', ch.id, {id: newId(), label: RIPOSTE_SPENT, aura: 'blue', isConcentration: false});
  resolveAttack(sessionId, roller, offer.defenderTokenId, offer.attackerTokenId, weaponIndex!, undefined, false, false,
    roller === 'DM' ? undefined : ch.id, ability.id);
  return {ok: true};
}

/** A leap continues the existing cast: never spends another slot or action. */
export function resolveOrbLeap(sessionId: string, rollId: string, targetTokenId?: string, end = false): {ok: true} | {ok: false; reason: string} {
  const entry = getRollEntry(rollId, sessionId), apply = entry?.apply, orb = apply?.orb;
  if (!entry || !apply || !orb?.available || !apply.attack) return {ok:false,reason:'That orb has no leap available.'};
  if (entry.pending && !entry.pending.done) return {ok:false,reason:"Roll this hit's damage before choosing its leap."};
  if (end) { setRollApply(rollId,{...apply,orb:{...orb,available:false}}); return {ok:true}; }
  const target = targetTokenId ? spellTarget(sessionId,targetTokenId) : null;
  const map = getMap(orb.origin.mapId);
  const leapRange = orb.initial ? 90 : (orb.leapRangeFt ?? 30);
  if (!target || target.mapId !== orb.origin.mapId || map?.sessionId !== sessionId ||
      getSessionById(sessionId)?.activeMapId !== target.mapId || orb.visited.includes(`${target.kind}:${target.refId}`) ||
      !tokensWithinDistanceFt(orb.origin,target,leapRange,map) ||
      !hasLineOfSight(orb.origin,target,map?.walls) ||
      (target.kind === 'monster' && getMonster(target.refId)?.objectKind))
    return {ok:false,reason:'Choose a new creature within range of the orb.'};
  const caster = apply.attack.attacker.kind === 'pc' ? getCharacter(apply.attack.attacker.refId) : getMonster(apply.attack.attacker.refId);
  if (caster?.sessionId !== sessionId) return {ok:false,reason:'The caster is no longer available.'};
  setRollApply(rollId,{...apply,orb:{...orb,available:false}});
  const orbTitle = orb.spellName || 'Chromatic Orb';
  resolveTargetedSpellAttack({sessionId,roller:entry.roller,title: `${orbTitle}${orb.initial ? '' : ` - leap ${orb.leapsUsed + 1}`}`,
    description:entry.description, attackBonus:apply.attack.bonus, attackBonusDetail:apply.attack.bonusDetail,
    toHitSteps:apply.attack.toHitSteps,dice:apply.dice,damageType:apply.damageType,targetTokenId:target.id,
    attacker:apply.attack.attacker, advantage:orb.initial ? apply.attack.advantage : undefined,
    diceRules: orb.diceRules,
    orb:{...orb,initial:false,leapsUsed:orb.leapsUsed + (orb.initial ? 0 : 1)}});
  return {ok:true};
}

/** Resolve a known on-hit maneuver as part of the pending weapon damage. */
export function resolveManeuver(sessionId: string, roller: string, rollId: string, abilityId: string): { ok: true } | { ok: false; reason: string } {
  const p = getRollEntry(rollId, sessionId)?.pending;
  const opportunity = p?.maneuver;
  const ch = p?.attacker.kind === 'pc' ? getCharacter(p.attacker.refId) : null;
  const ability = ch?.sheetAbilities.find(a => a.id === abilityId);
  const pool = ch?.resources['Superiority Dice'];
  const target = p?.target.kind === 'pc' ? getCharacter(p.target.refId) : p ? getMonster(p.target.refId) : null;
  if (!p || p.done || !opportunity || !ch || ch.sessionId !== sessionId || target?.sessionId !== sessionId ||
      !opportunity.abilityIds.includes(abilityId) || !ability || !isOnHitManeuver(ability))
    return { ok: false, reason: 'That hit no longer offers this maneuver.' };
  if (!pool || pool.used >= pool.max) return { ok: false, reason: 'No Superiority Dice left.' };
  if(p.live){materializeLiveDamage(sessionId,rollId);return resolveManeuver(sessionId,roller,rollId,abilityId);}
  const dice = withDiceMetadata({
    label:`${ability.name} — Superiority damage`,
  },()=>rollDicePool(Array.from({length:p.crit?2:1},(_,i)=>({expr:ch.superiorityDie||'d8',critical:i>0}))));
  if (dice.some(d => !d)) return { ok: false, reason: 'Invalid Superiority Die.' };
  const rolled = dice.reduce((sum, d) => sum + d!.total, 0);
  const amount = Math.max(0, Math.floor((opportunity.rawDamage + rolled) * opportunity.multiplier)
    - Math.floor(opportunity.rawDamage * opportunity.multiplier) - opportunity.minimumAdjustment);
  const steps = dice.map((d,i) => ({label: `${ability.name}${i>0?' CRIT':''}`, value: d!.total, faces: d!.rolls, diceExpression:d!.expr,critical:i>0}));
  const mods = amount === rolled ? [] : [{label: 'maneuver damage adjustment', value: amount - rolled}];
  setRollPending(rollId, {...p, maneuver: undefined, amount: p.amount + amount,
    damageParts:[...(p.damageParts??[{amount:p.amount,damageType:p.damageType}]),{amount,damageType:p.damageType}],
    weapon: `${p.weapon} + ${ability.name}`, dice: [...p.dice, ...steps], mods: [...p.mods, ...mods],
    damageBreakdown: {...p.damageBreakdown, dice: [...(p.damageBreakdown?.dice ?? p.dice), ...steps],
      mods: [...(p.damageBreakdown?.mods ?? p.mods), ...mods]}});
  setResource(ch.id, 'resources', 'Superiority Dice', {used: pool.used + 1});
  setSheetAbility('pc', ch.id, {...ability, maneuver: {...ability.maneuver!, active: false}});
  const spec = ability.maneuver!;
  const maneuverEntry=addRollLog(sessionId, {roller, label: ability.name, expr: ch.superiorityDie || 'd8', total: rolled,
    detail: `${ch.name}: ${ability.name} against ${p.target.name}. ${spec.save ? `DC ${opportunity.dc} ${spec.save.ability} save. ` : ''}${spec.note ?? ''}`,
    ...(spec.save ? {apply: {amount: 0, dc: opportunity.dc, save: spec.save.ability, onFail: spec.save.onFail, owner: ch.id, targetMode: 'single'}} : {}),
  });
  const struckToken=opportunity.targetTokenId?getToken(opportunity.targetTokenId):listTokens(getSessionById(sessionId)!.activeMapId!).find(t=>t.kind===p.target.kind&&t.refId===p.target.refId);
  if(spec.save&&struckToken){
    withDiceMetadata({label:`${ability.name} — ${spec.save.ability.toUpperCase()} Saving Throw`,target:struckToken},()=>resolveForcedSave(sessionId,maneuverEntry.id,struckToken.id));
    setRollApply(maneuverEntry.id,undefined);
  }
  resolveAttackDamage(sessionId, roller, rollId);
  return {ok: true};
}

/**
 * Cast the smite a hit made available (2024 Divine Smite: a bonus action right
 * after the hit). The choice is validated against what the character can
 * actually cast right now; then the opportunity is stamped USED before anything
 * is spent or rolled — so a retried or double-clicked request can neither spend
 * a second resource nor deal damage twice. Every smite die is rolled twice on a
 * crit; the dice deal their own type (radiant) against the target's traits.
 * Returns a reason on refusal so the caller can say why.
 */
export function resolveSmite(
  sessionId: string,
  roller: string,
  rollId: string,
  choice: SmiteChoice,
): { ok: true } | { ok: false; reason: string } {
  const entry = getRollEntry(rollId, sessionId);
  const sm = entry?.smite;
  if (!entry || !sm) return { ok: false, reason: 'That hit has no smite to take.' };
  if (sm.used) return { ok: false, reason: 'That smite was already taken.' };
  const ch = getCharacter(sm.owner);
  if (!ch || ch.sessionId !== sessionId) return { ok: false, reason: 'That character is gone.' };
  const ability = ch.sheetAbilities.find((a) => a.id === sm.abilityId);
  const spec = ability?.smite;
  if (!ability || !spec) return { ok: false, reason: `${sm.abilityName} is no longer on the sheet.` };
  const pending = entry.pending;
  // Older saved opportunities may have already applied their weapon damage.
  // Never turn those into a second hit or attempt to undo intervening changes.
  if (!pending || pending.done)
    return { ok: false, reason: 'That hit has already resolved; Smite must be chosen before its damage.' };
  const target = sm.target.kind === 'pc' ? getCharacter(sm.target.refId) : getMonster(sm.target.refId);
  if (!target || target.sessionId !== sessionId)
    return { ok: false, reason: 'That target is no longer available.' };
  const tok = getToken(sm.target.tokenId);
  const r = tok && tok.kind === sm.target.kind && tok.refId === sm.target.refId ? resolve(tok) : null;
  if (!r) return { ok: false, reason: 'That target is no longer on the map.' };
  if (!smiteChoices(ch, ability).includes(choice)) {
    return {
      ok: false,
      reason: choice === 'free'
        ? `No free ${ability.name} left — it returns on a Long Rest.`
        : `No level-${choice} spell slot left.`,
    };
  }

  if(getSessionById(sessionId)?.activeTurnTokenId && ch.sheetAbilities.some(ab=>ab.hitUsedTurn===`bonus:${turnKey(sessionId)}`)) return {ok:false,reason:'A bonus-action hit spell was already used this turn.'};
  if(pending.live){materializeLiveDamage(sessionId,rollId);return resolveSmite(sessionId,roller,rollId,choice);}
  setSheetAbility('pc',ch.id,{...ability,hitUsedTurn:`bonus:${turnKey(sessionId)}`});
  // Claim the opportunity FIRST: nothing below can run twice for this hit.
  setRollSmite(rollId, { ...sm, used: true });

  // Spend exactly one resource.
  const spellLevel = Math.max(1, ability.level ?? 1);
  let castLevel: number;
  if (choice === 'free') {
    castLevel = spellLevel;
    const key = spec.freeUse!.counter;
    const cur = ch.resources[key];
    setResource(ch.id, 'resources', key, { max: Math.max(1, cur?.max ?? 1), used: (cur?.used ?? 0) + 1 });
  } else {
    castLevel = typeof choice==='string'?Number(choice.slice(5)):choice;
    spendSpellSlot(ch.id, castLevel,typeof choice==='string'?'pact':undefined);
  }

  // Roll: every term, twice on a crit (RAW: all of the attack's damage dice).
  const targetMonster = sm.target.kind === 'monster' ? getMonster(sm.target.refId) : null;
  const terms = smiteDiceTerms(spec, spellLevel, castLevel, targetMonster?.creatureType);
  const steps: NonNullable<RollReveal['damageDice']> = [];
  const faces: string[] = [];
  let rolled = 0;
  const smiteRolls=withDiceMetadata({
    label:`${ability.name} — ${spec.damageType} damage`,
  },()=>rollDicePool(terms.flatMap(expr=>Array.from({length:sm.crit?2:1},(_,i)=>({expr,critical:i>0})))));
  let smiteIndex=0;
  for (const term of terms) {
    for (let i = 0; i < (sm.crit ? 2 : 1); i++) {
      const r = smiteRolls[smiteIndex++];
      if (!r) continue;
      rolled += r.total;
      steps.push({ label: `${ability.name}${i?' CRIT':''}`, value: r.total, faces: r.rolls, diceExpression:r.expr,critical:i>0 });
      faces.push(`${term}[${r.rolls.join(',')}]`);
    }
  }

  // Its own damage type against the target's traits (a spell: magical).
  const mult = damageMultiplier(spec.damageType, r.resistances, r.weaknesses, r.immunities, { magical: true });
  const amount = Math.floor(rolled * mult);
  const adjustment = amount !== rolled
    ? [{ label: `${spec.damageType} ${mult === 0 ? 'immune' : mult < 1 ? 'resisted' : 'vulnerable'}`, value: amount - rolled }]
    : [];
  const smiteSteps = steps.map(step => ({ ...step, label: `${ability.name} ${step.label}` }));
  setRollPending(rollId, {
    ...pending,
    amount: pending.amount + amount,
    damageParts: [...(pending.damageParts??[{amount:pending.amount,damageType:pending.damageType}]),{amount,damageType:spec.damageType,spell:ability.name}],
    weapon: `${pending.weapon} + ${ability.name}`,
    dice: [...pending.dice, ...smiteSteps],
    mods: [...pending.mods, ...adjustment],
    damageBreakdown: {
      dice: [...(pending.damageBreakdown?.dice ?? pending.dice), ...smiteSteps],
      mods: [...(pending.damageBreakdown?.mods ?? pending.mods), ...adjustment],
      mixedTypes: true,
    },
  });

  const how = mult === 0 ? ' (immune)' : mult < 1 ? ' (½ resisted)' : mult > 1 ? ' (×2 vulnerable)' : '';
  const via = choice === 'free' ? 'free casting' : `level-${castLevel} slot`;
  addRollLog(sessionId, {
    roller,
    label: ability.name,
    expr: choice === 'free' ? 'free' : `L${castLevel}`,
    total: amount,
    detail:
      `${ch.name} smites ${sm.target.name} (${via}): ${faces.join(' + ')} = ${amount} ` +
      `${spec.damageType}${how}${sm.crit ? ' — CRIT' : ''}`,
  });
  resolveAttackDamage(sessionId, roller, rollId);
  return { ok: true };
}

/**
 * The second half of a two-step attack: play the damage that was rolled on the
 * hit and actually take it off the target. The numbers were computed at hit time
 * (so mastery/stance riders, resistance and the crit can't drift); this applies
 * them, logs the damage roll with its own dice reveal, and stamps the pending
 * payload `done` so a double-click can't damage twice.
 */
function countDiceInExpr(expr: string): number {
  let count = 0;
  for (const m of expr.replace(/\s+/g, '').matchAll(/(\d*)d(\d+)/gi)) count += Number(m[1] || 1);
  return count;
}
function flatBonusInExpr(expr: string): number {
  let flat = 0;
  for (const m of expr.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/gi)) {
    if (m[3] === undefined) flat += (m[4] === '-' ? -1 : 1) * Number(m[5]);
  }
  return flat;
}
function applyCustomSpellEffectToEntity(opts: {
  sessionId: string;
  casterKind: TokenKind;
  casterId: string;
  spellName: string;
  castLevel?: number;
  castId: string;
  concentration: boolean;
  dc: number;
  targetKind: TokenKind;
  targetRefId: string;
  customEffect: SpellCustomEffect;
  visualRollId?: string;
}): { appliedLabel?: string; curedLabels: string[] } {
  const { sessionId, casterKind, casterId, spellName, castLevel, castId, concentration, dc, targetKind, targetRefId, customEffect, visualRollId } = opts;
  const target = targetKind === 'pc' ? getCharacter(targetRefId) : getMonster(targetRefId);
  if (!target) return { curedLabels: [] };
  const curedLabels: string[] = [];
  const cureSet = new Set((customEffect.cureConditions ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (cureSet.size > 0) {
    for (const c of target.conditions) {
      if (!c.isConcentration && cureSet.has(c.label.trim().toLowerCase())) {
        curedLabels.push(c.label);
        clearCondition(targetKind, targetRefId, c.id);
      }
    }
  }
  const label = customEffect.conditionLabel?.trim();
  let appliedLabel: string | undefined;
  if (label && !isDeadEntity(targetKind, target)) {
    const refreshed = targetKind === 'pc' ? getCharacter(targetRefId) : getMonster(targetRefId);
    const spellKeyNorm = abilityKey({ name: spellName });
    for (const existing of refreshed?.conditions ?? []) {
      if (
        !existing.isConcentration &&
        existing.combatEffect?.casterKind === casterKind &&
        existing.combatEffect?.casterId === casterId &&
        abilityKey({ name: existing.combatEffect.spell }) === spellKeyNorm
      ) {
        clearCondition(targetKind, targetRefId, existing.id);
      }
    }
    const round = getSessionById(sessionId)?.combatRound ?? 0;
    const rounds = customEffect.durationRounds ?? (concentration ? 10 : undefined);
    const shortExpiry = Boolean(
      customEffect.untilTargetStart ||
      customEffect.untilCasterEnd ||
      customEffect.nextAttackDisadvantage ||
      customEffect.nextAttackAdvantage,
    );
    const phase = customEffect.repeatPhase
      ?? (customEffect.repeatSave ? 'end' : customEffect.repeatDamage?.trim() ? 'start' : undefined);
    setCondition(targetKind, targetRefId, {
      id: newId(),
      label,
      aura: customEffect.aura ?? 'red',
      isConcentration: false,
      ...(customEffect.note?.trim() ? { customText: customEffect.note.trim() } : {}),
      combatEffect: {
        casterKind,
        casterId,
        spell: spellName,
        castLevel,
        castId,
        ...(visualRollId ? { visualRollId } : {}),
        concentration,
        ...(shortExpiry
          ? { expiresAt: Date.now() + 12_000 }
          : rounds && rounds > 0
            ? { expiresAt: Date.now() + rounds * 6000, ...(round > 0 ? { expiresRound: round + rounds } : {}) }
            : {}),
        ...(customEffect.repeatSave ? { save: customEffect.repeatSave.toUpperCase(), dc } : {}),
        ...(phase ? { phase } : {}),
        ...(customEffect.repeatDamage?.trim()
          ? {
              dice: customEffect.repeatDamage.trim(),
              damageType: customEffect.repeatDamageType,
              saveBeforeDamage: customEffect.saveBeforeDamage ?? false,
            }
          : {}),
        ...(customEffect.tempHpPerTurn ? { tempHpPerTurn: customEffect.tempHpPerTurn } : {}),
        ...(customEffect.acBonus !== undefined ? { acBonus: customEffect.acBonus } : {}),
        ...(customEffect.baseAc !== undefined ? { baseAc: customEffect.baseAc, baseAcAddsDex: customEffect.baseAcAddsDex } : {}),
        ...(customEffect.attackBonus !== undefined ? { attackBonus: customEffect.attackBonus } : {}),
        ...(customEffect.saveBonus !== undefined ? { saveBonus: customEffect.saveBonus } : {}),
        ...(customEffect.attackBonusDice?.trim() ? { attackBonusDice: customEffect.attackBonusDice.trim() } : {}),
        ...(customEffect.saveBonusDice?.trim() ? { saveBonusDice: customEffect.saveBonusDice.trim() } : {}),
        ...(customEffect.grantsAdvantageToAttackers ? { grantsAdvantageToAttackers: true } : {}),
        ...(customEffect.nextAttackAdvantage ? { nextAttackAdvantage: true } : {}),
        ...(customEffect.attackDisadvantage ? { attackDisadvantage: true } : {}),
        ...(customEffect.nextAttackDisadvantage ? { nextAttackDisadvantage: true } : {}),
        ...(customEffect.checkDisadvantage ? { checkDisadvantage: true } : {}),
        ...(customEffect.speedBonus ? { speedBonus: customEffect.speedBonus } : {}),
        ...(customEffect.speedReduction ? { speedReduction: customEffect.speedReduction } : {}),
        ...(customEffect.slow ? { slow: true } : {}),
        ...(customEffect.zeroSpeed ? { zeroSpeed: true } : {}),
        ...(customEffect.preventsHealing ? { preventsHealing: true } : {}),
        ...(customEffect.noOpportunityAttacks ? { noOpportunityAttacks: true } : {}),
        ...(customEffect.suppressesInvisibility ? { suppressesInvisibility: true } : {}),
        ...(customEffect.untilTargetStart ? { untilTargetStart: true } : {}),
        ...(customEffect.untilCasterEnd ? { untilCasterEnd: true } : {}),
        ...(customEffect.nextAttackAdvantage || customEffect.nextAttackDisadvantage ? { once: true } : {}),
        ...(customEffect.resistDamageTypes?.length ? { resistDamageTypes: customEffect.resistDamageTypes } : {}),
        ...(customEffect.immuneConditions?.length ? { immuneConditions: customEffect.immuneConditions } : {}),
      },
    });
    const afterCond = (targetKind === 'pc' ? getCharacter(targetRefId) : getMonster(targetRefId))?.conditions.find(
      (c) => c.combatEffect?.castId === castId && c.label === label,
    );
    if (afterCond) {
      appliedLabel = label;
      queueSpellImpact(sessionId, targetKind, targetRefId, spellName, visualRollId);
    }
  }
  return { appliedLabel, curedLabels };
}

export function resolveAttackDamage(
  sessionId: string,
  roller: string,
  rollId: string,
  impactRollId?: string,
): boolean {
  materializeLiveDamage(sessionId,rollId);
  const entry = getRollEntry(rollId, sessionId);
  const p = entry?.pending;
  if (!entry || !p || p.done) return false;
  if (p.rayHits?.length && p.rayDice) {
    const attacker = p.attacker.kind === 'pc' ? getCharacter(p.attacker.refId) : getMonster(p.attacker.refId);
    if (attacker?.sessionId !== sessionId) return false;
    setRollPending(rollId, { ...p, done: true });
    const dice = p.rayDice;
    const flatFromExpr = flatBonusInExpr(dice);
    const terms: { expr: string; critical?: boolean }[] = [];
    const saveDice: import('../../shared/dice.js').SaveDieInfo[] = [];
    const rayTermRanges: { normalIndex: number; critIndex?: number }[] = [];
    for (let i = 0; i < p.rayHits.length; i++) {
      const hit = p.rayHits[i];
      const normalIndex = terms.length;
      terms.push({ expr: dice });
      let critIndex: number | undefined;
      const critExpr = hit.crit ? criticalDiceExpression(dice) : '';
      if (hit.crit && critExpr) {
        critIndex = terms.length;
        terms.push({ expr: critExpr, critical: true });
      }
      rayTermRanges.push({ normalIndex, critIndex });
      const diceCount = countDiceInExpr(dice) + (critExpr ? countDiceInExpr(critExpr) : 0);
      for (let k = 0; k < diceCount; k++) {
        saveDice.push({
          rollKind: 'damage',
          target: { kind: hit.target.kind, refId: hit.target.refId, tokenId: hit.tokenId },
          modifier: (p.rayDamageBonus?.value ?? 0) + flatFromExpr,
          dc: 0,
          group: String(i),
          crit: hit.crit,
          damageType: p.damageType,
        });
      }
    }
    const rolledTerms = withDiceMetadata({ label: `${p.weapon} — Spell Damage`, saveDice }, () => rollDicePool(terms));
    const damageRollId = newId();
    let totalApplied = 0;
    const detailParts: string[] = [];
    const revealDice: NonNullable<RollReveal['damageDice']> = [];
    const revealMods: NonNullable<RollReveal['damageMods']> = [];
    let lastHpNote: RollEntry['hpNote'];
    for (let i = 0; i < p.rayHits.length; i++) {
      const hit = p.rayHits[i];
      const range = rayTermRanges[i];
      const first = rolledTerms[range.normalIndex];
      const second = range.critIndex !== undefined ? rolledTerms[range.critIndex] : undefined;
      const tok = getToken(hit.tokenId) ?? listTokens(getSessionById(sessionId)?.activeMapId ?? '').find(t => t.kind === hit.target.kind && t.refId === hit.target.refId);
      const t = tok && resolve(tok);
      if (!t) continue;
      let dmg = (first?.total ?? 0) + (second?.total ?? 0);
      const faces = [...(first?.rolls ?? []), ...(second?.rolls ?? [])];
      revealDice.push({ label: `Ray ${hit.rayIndex + 1} (${hit.target.name})`, value: dmg, faces, diceExpression: dice });
      if (p.rayDamageBonus?.value) {
        dmg += p.rayDamageBonus.value;
        revealMods.push({ label: `${p.rayDamageBonus.label} (Ray ${hit.rayIndex + 1})`, value: p.rayDamageBonus.value });
      }
      const mult = damageMultiplier(p.damageType, t.resistances, t.weaknesses, t.immunities, { magical: true });
      let applied = Math.max(0, Math.floor(dmg * mult));
      const hitDamageParts: HpDamagePart[] = [{ amount: applied, damageType: p.damageType }];
      if (tok) {
        const mark = markedDamage(p.attacker.kind, p.attacker.refId, tok, hit.crit);
        applied += mark.amount;
        hitDamageParts.push(...mark.parts);
        revealDice.push(...mark.dice);
        revealMods.push(...mark.mods);
      }
      totalApplied += applied;
      if (applied > 0) {
        lastHpNote = applyDamageNoted(
          t.kind,
          t.refId,
          applied,
          p.damageType,
          p.attacker,
          hit.crit,
          impactRollId ?? damageRollId,
          p.weapon,
          hitDamageParts,
          { id: rollId, order: hit.rayIndex },
        ) ?? lastHpNote;
        noteConcentration(sessionId, t.kind, t.refId, applied);
      }
      let rayFxTxt = '';
      if (p.customEffect && p.customEffectMeta && hasActiveCustomEffect(p.customEffect)) {
        const dest = p.customEffect.target === 'self' ? p.attacker : { kind: t.kind, refId: t.refId };
        const ceRes = applyCustomSpellEffectToEntity({
          sessionId,
          casterKind: p.attacker.kind,
          casterId: p.attacker.refId,
          spellName: p.customEffectMeta.spellName,
          castLevel: p.customEffectMeta.castLevel,
          castId: p.customEffectMeta.castId,
          concentration: p.customEffectMeta.concentration,
          dc: p.customEffectMeta.dc,
          targetKind: dest.kind,
          targetRefId: dest.refId,
          customEffect: p.customEffect,
          visualRollId: damageRollId,
        });
        const notes: string[] = [];
        if (ceRes.appliedLabel) notes.push(ceRes.appliedLabel);
        if (ceRes.curedLabels.length) notes.push(`cured ${ceRes.curedLabels.join(', ')}`);
        if (notes.length) rayFxTxt = ` · ${notes.join(', ')}`;
      }
      detailParts.push(`Ray ${hit.rayIndex + 1} → ${t.name}: ${applied}${p.damageType ? ` ${p.damageType}` : ''} [${faces.join(',')}]${hit.crit ? ' (CRIT)' : ''}${rayFxTxt}`);
    }
    addRollLog(sessionId, {
      roller,
      label: 'Damage',
      expr: p.weapon,
      total: totalApplied,
      detail: `${p.weapon}: ${detailParts.join(' · ')} (total ${totalApplied}${p.damageType ? ` ${p.damageType}` : ''} damage)`,
      hpNote: lastHpNote,
      reveal: {
        presentedLive: usingPhysicalDice(),
        kind: 'damage',
        title: `${p.weapon} — Spell Damage`,
        attacker: entry.reveal?.attacker ?? attacker.name,
        target: p.target.name,
        outcome: p.crit ? 'crit' : 'hit',
        damageDice: revealDice,
        ...(revealMods.length ? { damageMods: revealMods } : {}),
        damage: totalApplied,
        ...(p.damageType ? { damageType: p.damageType } : {}),
      },
      hideMods: hidesMods(p.attacker.kind, p.attacker.refId),
    }, damageRollId);
    return true;
  }
  const target = p.target.kind === 'pc' ? getCharacter(p.target.refId) : getMonster(p.target.refId);
  const attacker = p.attacker.kind === 'pc' ? getCharacter(p.attacker.refId) : getMonster(p.attacker.refId);
  if (target?.sessionId !== sessionId || attacker?.sessionId !== sessionId) return false;
  // Claim it FIRST — two clicks racing in must not both apply.
  setRollPending(rollId, { ...p, done: true });
  if (entry.smite && !entry.smite.used)
    setRollSmite(rollId, { ...entry.smite, used: true });

  const agathysBeforeHit = captureAgathysBeforeHit(!!p.isMeleeAttack, p.target.kind, p.target.refId, !!p.attacker);
  const damageRollId = newId();
  const hpNote = applyDamageNoted(
    p.target.kind,
    p.target.refId,
    p.amount,
    p.damageType,
    p.attacker,
    p.crit,
    impactRollId ?? damageRollId,
    [p.weapon,...p.dice.map(d=>d.label)].join(" + "),
    p.damageParts,
    p.impact,
    p.weaponFx,
  );
  noteConcentration(sessionId, p.target.kind, p.target.refId, p.amount);
  if (agathysBeforeHit) {
    maybeTriggerArmorOfAgathys(sessionId, p.target.kind, p.target.refId, p.attacker, !!p.isMeleeAttack, agathysBeforeHit);
  }
  let pendingFxNote = '';
  if (p.customEffect && p.customEffectMeta && hasActiveCustomEffect(p.customEffect)) {
    const dest = p.customEffect.target === 'self' ? p.attacker : { kind: p.target.kind, refId: p.target.refId };
    const ceRes = applyCustomSpellEffectToEntity({
      sessionId,
      casterKind: p.attacker.kind,
      casterId: p.attacker.refId,
      spellName: p.customEffectMeta.spellName,
      castLevel: p.customEffectMeta.castLevel,
      castId: p.customEffectMeta.castId,
      concentration: p.customEffectMeta.concentration,
      dc: p.customEffectMeta.dc,
      targetKind: dest.kind,
      targetRefId: dest.refId,
      customEffect: p.customEffect,
      visualRollId: damageRollId,
    });
    const fxParts: string[] = [];
    if (ceRes.appliedLabel) fxParts.push(ceRes.appliedLabel);
    if (ceRes.curedLabels.length) fxParts.push(`cured ${ceRes.curedLabels.join(', ')}`);
    if (fxParts.length) pendingFxNote = ` · ${fxParts.join(', ')}`;
  }
  const linkedTarget=p.spellLink&&listTokens(getSessionById(sessionId)?.activeMapId??'').find(t=>t.kind===p.target.kind&&t.refId===p.target.refId);
  addRollLog(sessionId, {
    roller,
    label: 'Damage',
    expr: p.weapon,
    total: p.amount,
    detail: `${p.weapon} → ${p.target.name}: ${p.amount}${p.damageBreakdown?.mixedTypes ? ' mixed-type' : p.damageType ? ` ${p.damageType}` : ''} damage${p.crit ? ' — CRIT' : ''}${pendingFxNote}`,
    hpNote,
    reveal: {
      presentedLive:!!p.damagePresented&&usingPhysicalDice(),
      kind: 'damage',
      attacker: entry.reveal?.attacker ?? attacker.name,
      target: p.target.name,
      outcome: p.crit ? 'crit' : 'hit',
      ...(p.dice.length ? { damageDice: p.dice } : {}),
      ...(p.diceTrigger?{diceTrigger:p.diceTrigger}:{}),
      ...(p.mods.length ? { damageMods: p.mods } : {}),
      ...(p.damageBreakdown ? { damageBreakdown: p.damageBreakdown } : {}),
      damage: p.amount,
      ...(p.damageType ? { damageType: p.damageType } : {}),
    },
    hideMods: hidesMods(p.attacker.kind, p.attacker.refId),
  }, damageRollId);
  if(p.spellLink&&linkedTarget)linkedDamageComplete(sessionId,roller,p.spellLink,linkedTarget,p.spellDamageAmount??p.amount,impactRollId??damageRollId);
  if (p.deferredTriggers) {
    executePostHitWeaponTriggers(
      sessionId,
      roller,
      damageRollId,
      p.attacker,
      { kind: p.target.kind, refId: p.target.refId },
      p.deferredTriggers,
    );
  }
  return true;
}

/** Present the completed hit before a follow-up area spell requests its dice.
 * No damage, resource, or log entry is committed by this presentation pause. */
export function presentAttackDamage(sessionId:string,rollId:string){
 const entry=getRollEntry(rollId,sessionId),p=entry?.pending;
 if(!p||p.done||p.damagePresented)return;
 if(presentLiveCalculation(`weapon-damage:${rollId}`,{
  kind:'damage',attacker:entry!.reveal?.attacker??entry!.roller,target:p.target.name,
  title:`${p.weapon} — Damage Roll`,outcome:p.crit?'crit':'hit',
  damageDice:p.dice,damageMods:p.mods,damageBreakdown:p.damageBreakdown,
  damage:p.amount,damageType:p.damageType,
 }))setRollPending(rollId,{...p,damagePresented:true});
}

export function resolveForcedSave(
  sessionId: string,
  rollId: string,
  tokenId: string,
  advantage?: Advantage,
  instanceIndex?: number,
  presentedLive=false,
  area?:PlacedAreaSave,
  areaSave?: { faces: number[]; condRoll?: { bonus: number; notes: string[] } },
): void {
  const src = getRollEntry(rollId, sessionId);
  const apply = src?.apply;
  if (!apply || apply.orb) return;
  const tok = spellTarget(sessionId, tokenId);
  if (!tok) return;
  const r = resolve(tok);
  if (!r) return;
  if (spellApplyTargetError(sessionId, src!, tokenId,area)) return;
  if(apply.effect?.spell==='Hypnotic Pattern'&&(r.conditionLabels.some(c=>c.toLowerCase()==='blinded')||r.immunities.some(c=>/\bcharmed\b/i.test(c))))return;
  if (apply.healing) {
    const consumed = apply.consumedTargets ?? [];
    // One recipient per creature, even if the DM placed two copies of its token.
    if (consumed.some(id => {
      const previous = getToken(id);
      return previous?.kind === tok.kind && previous.refId === tok.refId;
    }) || (apply.maxTargets && consumed.length >= apply.maxTargets) ||
        (apply.targetMode === 'single' && consumed.length)) return;
    const recipient = tok.kind === 'pc' ? getCharacter(tok.refId) : getMonster(tok.refId);
    if (!recipient) return;
    const dead = isDeadEntity(tok.kind, recipient);
    if(recipient.conditions.some(c=>c.combatEffect?.preventsHealing) && !apply.customEffect){addRollLog(sessionId,{roller:src!.roller,label:'Healing prevented',expr:'Chill Touch',total:0,detail:`${r.name}: Chill Touch prevents healing.`});setRollApply(rollId,{...apply,consumedTargets:[...consumed,tokenId]});return;}
    const healBlocked = recipient.conditions.some(c=>c.combatEffect?.preventsHealing);
    const amount = healBlocked ? 0 : Math.max(0, apply.amount);
    const hpNote = !dead && amount > 0
      ? applyDamageNoted(tok.kind, tok.refId, -amount, undefined, undefined, false,
        src?.reveal ? src.id : undefined, src?.label ?? src?.expr)
      : undefined;
    let ceTxt = '';
    if (!dead && apply.customEffect && apply.customEffectMeta && apply.caster && hasActiveCustomEffect(apply.customEffect)) {
      const dest = apply.customEffect.target === 'self' ? apply.caster : { kind: tok.kind, refId: tok.refId };
      const ceRes = applyCustomSpellEffectToEntity({
        sessionId,
        casterKind: apply.caster.kind,
        casterId: apply.caster.refId,
        spellName: apply.customEffectMeta.spellName,
        castLevel: apply.customEffectMeta.castLevel,
        castId: apply.customEffectMeta.castId,
        concentration: apply.customEffectMeta.concentration,
        dc: apply.dc,
        targetKind: dest.kind,
        targetRefId: dest.refId,
        customEffect: apply.customEffect,
        visualRollId: src?.id,
      });
      const fxNotes: string[] = [];
      if (ceRes.appliedLabel) fxNotes.push(ceRes.appliedLabel);
      if (ceRes.curedLabels.length) fxNotes.push(`cured ${ceRes.curedLabels.join(', ')}`);
      if (fxNotes.length) ceTxt = ` · ${fxNotes.join(', ')}`;
    }
    setRollApply(rollId, { ...apply, consumedTargets: [...consumed, tokenId] });
    addRollLog(sessionId, {
      roller: src!.roller, label: 'Healing', expr: `${src!.label ?? src!.expr} → ${r.name}`,
      total: dead ? 0 : amount,
      detail: dead ? `${r.name} is dead; healing has no effect`
        : healBlocked ? `${r.name}: Chill Touch prevents healing${ceTxt}`
          : `${r.name}: +${amount} HP from the existing ${src!.label ?? src!.expr} roll${ceTxt}`,
      hpNote,
    });
    return;
  }
  const resolutionRollId = newId();
  let appliedSpellCondition=false;
  let appliedCustomText = '';
  const applyCustomNow = () => {
    if (!apply.customEffect || !apply.customEffectMeta || !apply.caster || !hasActiveCustomEffect(apply.customEffect)) return;
    const dest = apply.customEffect.target === 'self' ? apply.caster : { kind: tok.kind, refId: tok.refId };
    const ceRes = applyCustomSpellEffectToEntity({
      sessionId,
      casterKind: apply.caster.kind,
      casterId: apply.caster.refId,
      spellName: apply.customEffectMeta.spellName,
      castLevel: apply.customEffectMeta.castLevel,
      castId: apply.customEffectMeta.castId,
      concentration: apply.customEffectMeta.concentration,
      dc: apply.dc,
      targetKind: dest.kind,
      targetRefId: dest.refId,
      customEffect: apply.customEffect,
      visualRollId: resolutionRollId,
    });
    if (ceRes.appliedLabel) appliedSpellCondition = true;
    const parts: string[] = [];
    if (ceRes.appliedLabel) parts.push(ceRes.appliedLabel);
    if (ceRes.curedLabels.length) parts.push(`cured ${ceRes.curedLabels.join(', ')}`);
    if (parts.length) appliedCustomText = ` · ${parts.join(', ')}`;
  };
  const applyFailedCondition = () => {
    if (apply.effect) {
      const effect = apply.effect;
      appliedSpellCondition=true;
      const isConc = !effect.commandWord && Boolean(effect.concentrationConditionId);
      const shortExpiry = Boolean(effect.untilTargetStart || effect.nextAttackDisadvantage);
      const round = getSessionById(sessionId)?.combatRound ?? 0;
      setCondition(tok.kind, tok.refId, {id:newId(),label:effect.condition,aura:'red',isConcentration:false,
        combatEffect:{casterKind:effect.casterKind,casterId:effect.casterId,spell:effect.spell,
          castId:effect.castId,castLevel:effect.castLevel,visualRollId:resolutionRollId,concentration:isConc,
          expiresAt:effect.commandWord?Date.now()+6000:shortExpiry?Date.now()+12000:effect.expiresAt,
          expiresRound:effect.expiresRound??(!effect.commandWord&&!shortExpiry&&round>0&&effect.durationRounds>0?round+effect.durationRounds:undefined),
          commandWord:effect.commandWord,commandStarted:effect.commandWord&&!round?true:undefined,
          save:effect.repeatSave,dc:apply.dc,phase:effect.repeatSave ? 'end' : undefined,dice:effect.repeatDamage,damageType:effect.damageType,saveBeforeDamage:!!effect.repeatDamage,attackDisadvantage:effect.attackDisadvantage,checkDisadvantage:effect.checkDisadvantage,
          nextAttackDisadvantage:effect.nextAttackDisadvantage,noOpportunityAttacks:effect.noOpportunityAttacks,untilTargetStart:effect.untilTargetStart,once:effect.once,grantsAdvantageToAttackers:effect.grantsAdvantageToAttackers,suppressesInvisibility:effect.suppressesInvisibility}});
    } else if (apply.onFail) setTokensCondition([tokenId], {label:apply.onFail,aura:'red',isConcentration:false});
    applyCustomNow();
  };
  // Spell damage is magical, so "nonmagical" resistances don't apply to it; Elemental Adept ignores matching resistance.
  const ignoreRes = !!apply.ignoreResistanceType && !!apply.damageType &&
    apply.damageType.toLowerCase() === apply.ignoreResistanceType.toLowerCase();
  const mult = damageMultiplier(
    apply.damageType, ignoreRes ? [] : r.resistances, r.weaknesses, r.immunities, { magical: true },
  );
  const typeTxt = apply.damageType ? ` ${apply.damageType}` : '';
  const defendedParts=(pass:boolean)=>apply.damagePools?.map(pool=>{
    const skip = !!apply.ignoreResistanceType && pool.damageType.toLowerCase() === apply.ignoreResistanceType.toLowerCase();
    return {damageType:pool.damageType,amount:Math.floor((pass?apply.saveDamage==='none'?0:Math.floor(pool.amount/2):pool.amount)*damageMultiplier(pool.damageType,skip?[]:r.resistances,r.weaknesses,r.immunities,{magical:true}))};
  });
  const defended=(pass:boolean)=>apply.damagePools?apply.damagePools.reduce((total,pool)=>{
    const skip = !!apply.ignoreResistanceType && pool.damageType.toLowerCase() === apply.ignoreResistanceType.toLowerCase();
    return total+Math.floor((pass?apply.saveDamage==='none'?0:Math.floor(pool.amount/2):pool.amount)*damageMultiplier(pool.damageType,skip?[]:r.resistances,r.weaknesses,r.immunities,{magical:true}));
  },0):Math.max(0,Math.floor((pass?apply.saveDamage==='none'?0:Math.floor(apply.amount/2):apply.amount)*mult));

  let dmg: number;
  let detail: string;
  let savePassed = false;
  let autoFailed = false;
  // A 'check' reveal for the save roll (the target's own d20), or an auto-fail
  // summary when a condition (e.g. Paralyzed) skips the roll under 5e RAW.
  let saveReveal: RollReveal | undefined;
  if (apply.attacks && apply.attack) {
    const index = apply.consumedAttacks ?? 0;
    if (index >= apply.attacks || (instanceIndex !== undefined && instanceIndex !== index)) return;
    // A hit finishes its existing Roll damage step before another ray can hide
    // that pending interaction. Automatic-damage sessions have no such pause.
    if (listRollLog(sessionId).some((entry) => entry.pending?.sourceRollId === rollId && !entry.pending.done)) return;
    const attacker = apply.attack.attacker.kind === 'pc'
      ? getCharacter(apply.attack.attacker.refId) : getMonster(apply.attack.attacker.refId);
    if (attacker?.sessionId !== sessionId) return;
    setRollApply(rollId, { ...apply, consumedAttacks: index + 1 });
    resolveTargetedSpellAttack({
      sessionId, roller: src!.roller, title: `${src!.expr} · ray ${index + 1}`,
      description: src!.description, attackBonus: apply.attack.bonus,
      attackBonusDetail: apply.attack.bonusDetail, toHitSteps: apply.attack.toHitSteps,
      dice: apply.dice, damageType: apply.damageType, targetTokenId: tokenId,
      damageBonus: apply.damageBonus,
      advantage: index === 0 ? apply.attack.advantage ?? advantage : advantage,
      attacker: apply.attack.attacker, sourceRollId: rollId,
      impact:{id:rollId,order:index},
      ...(apply.attack.customEffect && apply.attack.customEffectMeta
        ? { onHitCustomEffect: { ...apply.attack.customEffectMeta, customEffect: apply.attack.customEffect } }
        : {}),
    });
    return;
  }
  if (apply.darts || apply.split) {
    // A split spell (e.g. Magic Missile): assign ONE dart per clicked target —
    // auto-hit, no save. The dart index is a SERVER counter (consumedDarts), NOT
    // the client's instanceIndex, so a replayed / double-clicked event can't spend
    // more darts than the spell has (previously any index < darts re-rolled fresh
    // damage — an infinite faucet). New entries roll the dart's dice on the click;
    // legacy entries apply a pre-rolled instance by index.
    void instanceIndex; // ignored: the server owns the dart budget now
    if(listRollLog(sessionId).some(e=>e.pending?.shield&&!e.pending.done&&e.pending.target.kind===tok.kind&&e.pending.target.refId===tok.refId))return;
    const dartTotal = apply.darts ?? apply.split?.length ?? 0;
    const dartIdx = apply.consumedDarts ?? 0;
    if (dartIdx >= dartTotal) return; // all darts already assigned
    let base: number;
    let dartFaces: number[] = [];
    if (apply.dice && apply.darts) {
      const rolled = rollDice(apply.dice);
      base = rolled?.total ?? 0;
      dartFaces = rolled?.rolls ?? [];
    } else {
      base = apply.split?.[dartIdx] ?? 0;
    }
    const missile=src?.label?.toLowerCase()==='magic missile';
    const shield=missile?shieldGate(sessionId,tok.kind,tok.refId):undefined;
    // A dart's fixed spell bonus is distinct from its die face (not CHA).
    const dartBreakdown=apply.dice&&dartFaces.length?diceReveal(src?.roller??'DM',{
      expr:apply.dice,total:base,rolls:dartFaces,detail:'',
    }):undefined;
    const dartDice=dartBreakdown?.damageDice??[{label:apply.dice??'dart',value:base,faces:dartFaces}];
    const dartBonus=(dartBreakdown?.damageMods??[]).map(step=>({...step,label:step.label==='flat'?`${missile?'Magic Missile':'Spell'} bonus`:step.label}));
    dmg = missile&&shieldAcBonus((tok.kind==='pc'?getCharacter(tok.refId):getMonster(tok.refId))!)?0:Math.floor(base * mult);
    const dartRollId = newId();
    const dartNote = shield?undefined:applyDamageNoted(r.kind, r.refId, dmg, apply.damageType, undefined, false, dartRollId, spellImpactName(src?.expr)??spellImpactName(src?.label),undefined,{id:rollId,order:dartIdx});
    if(!shield)noteConcentration(sessionId, r.kind, r.refId, dmg);
    setRollApply(rollId, { ...apply, consumedDarts: dartIdx + 1 }); // spend the dart
    addRollLog(sessionId, {
      roller: src?.roller ?? 'DM',
      label: 'Damage',
      total: dmg,
      expr: `dart ${dartIdx + 1}`,
      detail: shield?`${r.name}: Magic Missile targets you ? choose Shield or pass.`:missile&&dmg===0?`${r.name}: Shield blocks Magic Missile ? no damage.`:`${r.name}: takes ${dmg}${typeTxt}${mult !== 1 ? (mult === 0 ? ' (immune)' : mult < 1 ? ' (½ resisted)' : ' (×2 vulnerable)') : ''}`,
      hpNote: dartNote,
      ...(shield?{pending:{impact:{id:rollId,order:dartIdx},shield:{...shield,automatic:true},target:{kind:tok.kind,refId:tok.refId,name:r.name},attacker:apply.caster??{kind:'pc' as const,refId:apply.owner!},weapon:'Magic Missile',amount:dmg,crit:false,dice:dartDice,mods:[...dartBonus,...(dmg!==base?[{label:'Damage adjustment',value:dmg-base}]:[])],damageType:apply.damageType,owner:apply.owner}}:{}),
      // A quick per-dart damage burst (the animation fires once per assigned dart).
      reveal: {
        kind: 'damage',
        attacker: `${src?.expr ?? 'Spell'} · dart ${dartIdx + 1}`,
        target: r.name,
        outcome: 'hit',
        ...(!shield&&dmg>0&&apply.dice ? { damageDice: dartDice,damageMods:[...dartBonus,...(mult!==1?[{label:mult===0?'immune':mult<1?'resisted':'vuln',value:dmg-base}]:[])] } : {}),
        damage: shield?undefined:dmg,
        damageType: apply.damageType,
      },
    }, dartRollId);
    return;
  }
  // Each creature is resolved at most once per cast — RAW (one save vs an AoE),
  // and it blocks the accidental double-click that would otherwise double the hit.
  if ((apply.consumedTargets ?? []).some(id=>{const t=getToken(id);return t?.kind===tok.kind&&t.refId===tok.refId;})) return;
  if (apply.targetMode === 'single' && (apply.consumedTargets?.length ?? 0) > 0) return;
  if (apply.saveFirstDamage && apply.save && apply.effect) {
    // Phantasmal Killer (2024): initial WIS save, then full/half psychic
    // damage. Area spells deliberately retain their shared damage-first pool.
    const ability=apply.save,request=areaSaveRequest(tok,ability,apply.dc)!;
    request.mode=saveAdvantage(r.conditionLabels,ability,advantage,strFeatureAdv(r.kind,r.refId,ability)).state;
    const [out]=rollSaveBatch([{...request,passEffect:'Half damage; spell ends.',failEffect:'Full damage; disadvantage continues.'}],`${apply.effect.spell} — Initial ${ability} Saving Throw`);
    const total=out.total+request.extra,pass=!request.autoFail&&total>=apply.dc;
    addRollLog(sessionId,{roller:src!.roller,label:`${ability} save`,expr:`${apply.effect.spell} — Initial save`,total,
      detail:`${r.name}: ${ability} save ${total} vs DC ${apply.dc} — ${pass?'PASS: half damage; spell ends.':'FAIL: full damage; disadvantage on attacks and ability checks.'}`,
      hideMods:r.kind==='monster'&&getMonster(r.refId)?.disposition!=='friendly',
      reveal:{...checkReveal({who:r.name,title:`${apply.effect.spell} — Initial ${ability} Saving Throw`,face:out.face,total,
        steps:[{label:`${ability} save modifiers`,value:total-out.face}],outcome:pass?'pass':'fail'}),presentedLive:usingPhysicalDice(),visibilityTarget:{kind:tok.kind,refId:tok.refId}}});
    const rolled=withDiceMetadata({label:`${apply.effect.spell} — Initial Psychic Damage${pass?' (save for half)':''}`,target:tok},()=>rollDice(apply.saveFirstDamage!))!;
    const amount=Math.max(0,Math.floor((pass?Math.floor(rolled.total/2):rolled.total)*mult));
    const hpNote=amount?applyDamageNoted(r.kind,r.refId,amount,apply.damageType,undefined,false,resolutionRollId,apply.effect.spell):undefined;
    noteConcentration(sessionId,r.kind,r.refId,amount);
    if(!pass)applyFailedCondition();
    else if((apply.effect.casterKind==='pc'?getCharacter(apply.effect.casterId):getMonster(apply.effect.casterId))?.conditions.some(c=>c.isConcentration&&c.id===apply.effect!.castId))
      endConcentration(apply.effect.casterKind,apply.effect.casterId,`${apply.effect.spell} resisted`);
    if(appliedSpellCondition)queueSpellImpact(sessionId,tok.kind,tok.refId,apply.effect.spell,resolutionRollId);
    setRollApply(rollId,{...apply,amount:rolled.total,consumedTargets:[...(apply.consumedTargets??[]),tokenId]});
    addRollLog(sessionId,{roller:src!.roller,label:'Damage',expr:`${apply.effect.spell} — Initial damage`,total:amount,hpNote,
      detail:`${r.name}: ${rolled.detail}${pass?' ÷ 2 (save for half)':''}; takes ${amount} ${apply.damageType} damage. ${pass?'Spell ends.':'Repeat the WIS save at the end of its turn.'}`,
      reveal:{kind:'damage',title:`${apply.effect.spell} — Initial Psychic Damage`,attacker:apply.effect.spell,target:r.name,outcome:'none',
        damageDice:[{label:apply.saveFirstDamage,value:rolled.total,faces:rolled.rolls}],damageMods:amount!==rolled.total?[{label:pass?'Save / damage adjustment':'Damage adjustment',value:amount-rolled.total}]:[],
        damage:amount,damageType:apply.damageType,visibilityTarget:{kind:tok.kind,refId:tok.refId}}},resolutionRollId);
    return;
  }
  if (apply.save) {
    const ability = apply.save;
    const saveEffect = (pass: boolean) => {
      if (apply.effect?.commandWord) return pass ? 'Command resisted.' : `Command: ${apply.effect.commandWord} takes effect next turn. ${commandInstruction(apply.effect.commandWord)}`;
      if (apply.amount > 0) return `${pass ? 'Save passed' : 'Save failed'} - ${defended(pass)} ${apply.damageType ?? ''} damage${pass ? (apply.saveDamage === 'none' ? ' (avoided)' : ' (save for half)') : ''}.`;
      if (src?.label.trim().toLowerCase() === 'pushing attack') return pass ? 'Push resisted - target stays in place.' : 'Push succeeds - move the target up to 15 ft.';
      if (apply.effect) return pass ? `${apply.effect.spell} resisted - not ${apply.effect.condition}.` : `${apply.effect.spell} successful - ${apply.effect.condition}${apply.effect.repeatSave ? '; repeat the save at the end of each turn' : ''}.`;
      if (apply.onFail) return pass ? `${src?.label ?? 'Effect'} resisted - no ${apply.onFail}.` : `${src?.label ?? 'Effect'} successful - ${apply.onFail}.`;
      if (apply.customEffect?.conditionLabel) return pass ? `${src?.label ?? 'Effect'} resisted - not ${apply.customEffect.conditionLabel}.` : `${src?.label ?? 'Effect'} successful - ${apply.customEffect.conditionLabel}${apply.customEffect.repeatSave ? '; repeat the save at the end of each turn' : ''}.`;
      return `${src?.label ?? 'Effect'} ${pass ? 'resisted' : 'successful'}!`;
    };
    // Paralyzed/Stunned/Unconscious/Petrified auto-fail STR & DEX saves (no roll).
    const autoFail = saveAutoFail(r.conditionLabels, ability);
    if (autoFail) {
      autoFailed = true;
      dmg = defended(false); // auto-fail → full damage
      const condTxt = apply.effect?.condition || apply.onFail ? ` · ${apply.effect?.condition ?? apply.onFail}` : '';
      const pushNote = src?.label.trim().toLowerCase() === 'pushing attack' ? ' · Push succeeds — move the target up to 15 ft.' : '';
      applyFailedCondition();
      detail =
        `${r.name}: auto-fails (${autoFail}) vs DC ${apply.dc} — FAIL${apply.amount ? ` · takes ${dmg}${typeTxt}` : ''}${condTxt}${pushNote}${!apply.effect ? appliedCustomText : ''}`;
      saveReveal = {
        kind: 'check',
        attacker: r.name,
        title: `${apply.effect?.commandWord ? src?.expr : src?.label ?? 'Effect'} — ${ability.toUpperCase()} Saving Throw`,
        outcome: 'fail',
        autoFailReason: autoFail,
        effectOutcome: saveEffect(false),
        ...(apply.amount > 0 ? { damage: dmg, damageType: apply.damageType } : {}),
      };
    } else {
      const proficient = r.saveProficiencies.some(
        (s) => s.trim().toUpperCase() === ability.trim().toUpperCase(),
      );
      // The clicked creature's own armed adv/dis toggle folds in with its conditions.
      const adv = saveAdvantage(
        r.conditionLabels, ability, advantage, strFeatureAdv(r.kind, r.refId, ability),
      );
      const sb = saveBonus(r, ability);
      const targetEnt = tok.kind === 'pc' ? getCharacter(tok.refId) : getMonster(tok.refId);
      const cond = areaSave ? (areaSave.condRoll ?? { bonus: 0, notes: [] }) : (targetEnt ? rollBlessBaneBonus(targetEnt, 'save') : { bonus: 0, notes: [] });
      const extraTotal = sb.add + cond.bonus;
      const extraNote = `${sb.note}${cond.notes.length ? ` · ${cond.notes.join(', ')}` : ''}`;
      const runBatch = () => rollSaveBatch([{target:tok,c:r.c,ability,dc:apply.dc,mode:adv.state,proficient,extra:extraTotal,autoFail:false,passEffect:saveEffect(true),failEffect:saveEffect(false)}],`${apply.effect?.commandWord?src?.expr:src?.label??'Effect'} — ${ability.toUpperCase()} Saving Throw`);
      const [out] = areaSave ? withDiceSource(() => areaSave.faces, runBatch) : runBatch();
      const total = out.total + extraTotal;
      const pass = total >= apply.dc;
      savePassed = pass;
      const savedAmount = apply.saveDamage === 'none' ? 0 : Math.floor(apply.amount / 2);
      dmg = defended(pass);
      // A Battle Master rider applies its condition to a target that FAILS.
      const condTxt = !pass && (apply.effect?.condition || apply.onFail) ? ` · ${apply.effect?.condition ?? apply.onFail}` : '';
      if (!pass) applyFailedCondition();
      detail =
        `${r.name}: ${out.d20Detail} (${out.mod >= 0 ? '+' : ''}${out.mod}${out.proficient ? ' prof' : ''})${extraNote} = ${total} vs DC ${apply.dc} — ${pass ? 'PASS' : 'FAIL'}${apply.amount ? ` · takes ${dmg}${typeTxt}` : ''}${condTxt}${!pass && !apply.effect ? appliedCustomText : ''}` +
        (adv.reasons.length ? ` · ${adv.state ?? 'straight'}: ${adv.reasons.join(', ')}` : '');
      saveReveal = checkReveal({
        who: r.name,
        title: `${apply.effect?.commandWord?src?.expr:src?.label ?? 'Effect'} — ${ability.toUpperCase()} Saving Throw`,
        face: out.face,
        total,
        steps: [
          { label: ability.toUpperCase(), value: out.mod },
          ...(sb.add ? [{ label: 'bonus', value: sb.add }] : []),
          ...(cond.bonus ? [{ label: cond.notes.join(' + ') || 'Bless/Bane', value: cond.bonus }] : []),
        ],
        outcome: pass ? 'pass' : 'fail',
      });
      if(apply.amount>0){
        saveReveal.damage=dmg;saveReveal.damageType=apply.damageType;
        saveReveal.effectOutcome=`${pass?'Save passed':'Save failed'} - ${dmg} ${apply.damageType??''} damage${pass?(apply.saveDamage==='none'?' (avoided)':' (save for half)'):''}.`;
      }
      // Zero-damage control spells need the caster-facing meaning of the save.
      // Damage spells may still deal half damage on a pass, so do not call them unsuccessful.
      if (apply.amount === 0 && src?.label) {
        saveReveal.effectOutcome = pass ? `${src.label} resisted!` : `${src.label} successful!`;
        if(src.label.trim().toLowerCase()==='pushing attack')saveReveal.effectOutcome=pass?'Push resisted - target stays in place.':'Push succeeds - move the target up to 15 ft.';
        else if(apply.effect?.commandWord)saveReveal.effectOutcome=saveEffect(pass);
        else if(apply.effect) saveReveal.effectOutcome=pass?`${apply.effect.spell} resisted - not ${apply.effect.condition}.`:`${apply.effect.spell} successful - ${apply.effect.condition}${apply.effect.repeatSave ? '; repeat the save at the end of each turn' : ''}.`;
        else if(apply.onFail)saveReveal.effectOutcome=pass?`${src.label} resisted - no ${apply.onFail}.`:`${src.label} successful - ${apply.onFail}.`;
        else if(apply.customEffect?.conditionLabel)saveReveal.effectOutcome=pass?`${src.label} resisted - not ${apply.customEffect.conditionLabel}.`:`${src.label} successful - ${apply.customEffect.conditionLabel}${apply.customEffect.repeatSave?'; repeat the save at the end of each turn':''}.`;

      }
    }
  } else {
    dmg = defended(false);
    applyCustomNow();
    detail = dmg === 0 && appliedCustomText
      ? `${r.name}: ${appliedCustomText.replace(/^ · /, '')}`
      : `${r.name}: takes ${dmg}${typeTxt}${appliedCustomText}`;
  }
  // A real save waits for its own result. An auto-hit/auto-fail application
  // without a new reveal may instead share its still-playing cast animation.
  // Clients never wait on a source roll that has already finished or is hidden.
  const fxRollId = saveReveal ? resolutionRollId : src?.reveal ? src.id : undefined;
  if(apply.effect&&appliedSpellCondition)queueSpellImpact(sessionId,tok.kind,tok.refId,apply.effect.spell,fxRollId);
  const saveNote = dmg ? applyDamageNoted(r.kind, r.refId, dmg, apply.damageType, undefined, false, fxRollId, spellImpactName(src?.expr)??spellImpactName(src?.label), defendedParts(saveReveal?.outcome==='pass'),{id:rollId}) : undefined;
  if (!savePassed && apply.harmReduceMaxHp && dmg > 0 && apply.caster) {
    const beforeHarm = (r.kind === 'pc' ? getCharacter(r.refId) : getMonster(r.refId))?.maxHp;
    const afterHarm = applyHarmDebuff(r.kind, r.refId, dmg, apply.caster, apply.effect?.castId);
    if (beforeHarm !== undefined && afterHarm && afterHarm.maxHp < beforeHarm) {
      detail += ` · max HP reduced to ${afterHarm.maxHp}`;
    }
  }
  noteConcentration(sessionId, r.kind, r.refId, dmg);
  // Mark this target consumed so a repeat click on the same creature is rejected.
  setRollApply(rollId, {
    ...apply,
    consumedTargets: [...(apply.consumedTargets ?? []), tokenId],
  });
  addRollLog(sessionId, {
    // Attribute the resolution to whoever cast the spell (the source roll's
    // roller). Creature saves still use hidden-roll approval when enabled;
    // players receive their accepted outcome and damage without private math.
    roller: src?.roller ?? 'DM',
    label: apply.save ? `${apply.save.toUpperCase()} save` : 'Damage',
    expr: `DC ${apply.dc}`,
    total: dmg,
    detail,
    hpNote: saveNote,
    hideMods: r.kind === 'monster' && getMonster(r.refId)?.disposition !== 'friendly',
    ...(saveReveal ? { reveal: {...saveReveal,presentedLive:autoFailed?false:(presentedLive||usingPhysicalDice()),visibilityTarget:{kind:tok.kind,refId:tok.refId}} } : {}),
  }, resolutionRollId);
}

/**
 * Floating-menu convenience: when a save/damage spell/action is rolled AT a
 * specific target (right-click → roll), immediately roll that target's own save
 * and apply full/half damage — instead of requiring the DM's separate "Apply
 * damage" click-to-target step. Skipped for split spells (assign one instance per
 * click) and for rolls with no `apply` (attack/heal handle their own targeting).
 */
function autoApplyToTarget(
  sessionId: string,
  entry: RollEntry,
  targetTokenId?: string,
): void {
  // Preserve the area/split workflow; only reviewed or explicitly authored
  // single-target saves resolve immediately at the selected target.
  if (targetTokenId && entry.apply && !entry.apply.split && !entry.apply.darts &&
      (!entry.apply.save || entry.apply.targetMode === 'single'))
    resolveForcedSave(sessionId, entry.id, targetTokenId, undefined);
}

/**
 * Resolve a TARGETED attack-roll ability/action against a token's AC and
 * auto-apply typed damage on a hit (× resist/vuln) — the spell / monster-action
 * analogue of `resolveAttack`. Logs HIT/MISS with `vs AC N` (so visibility.ts
 * redacts it for players). Returns false if the target token is invalid, so the
 * caller can fall back to the untargeted to-hit-only log.
 */
export function resolveTargetedSpellAttack(opts: {
  linked?: LinkedSpellContext;
  sessionId: string;
  roller: string;
  title: string;
  description?: string;
  attackBonus: number;
  /** Labelled to-hit breakdown for the log, e.g. "+3[CHA] +2[PROF]". */
  attackBonusDetail?: string;
  /** The to-hit modifier steps (casting mod, proficiency, feat/item extras) for
   *  the reveal animation — added one at a time instead of a single "+N spell". */
  toHitSteps?: { label: string; value: number }[];
  dice?: string;
  damageType?: string;
  damageBonus?: {label:string;value:number};
  targetTokenId: string;
  advantage?: Advantage;
  /** The casting creature — credits a PC's kill count on a killing blow. */
  attacker?: { kind: TokenKind; refId: string };
  /** A placed spell force supplies reach/facing while its caster owns the roll. */
  originTokenId?: string;
  sourceRollId?: string;
  impact?: import('../../shared/types.js').HpFxEvent['impact'];
  orb?: OrbChain;
  isMeleeSpell?: boolean;
  diceRules?: DiceRulesSpec;
  autoResolveDamage?: boolean;
  castingMod?: number;
  proficiency?: number;
  onHitCustomEffect?: {
    spellName: string;
    castLevel?: number;
    castId: string;
    concentration: boolean;
    dc: number;
    customEffect: SpellCustomEffect;
  };
  liveResume?: {id:string;fixed:{face:number;detail:string;hit:boolean;crit:boolean;condBonus?:number;condNotes?:string[]}};
}): boolean {
  const tt = spellTarget(opts.sessionId, opts.targetTokenId);
  const t = tt && resolve(tt);
  if (!t) return false;
  const origin=opts.originTokenId?getToken(opts.originTokenId):undefined;
  const attackerToken = origin&&origin.mapId===tt!.mapId&&opts.attacker?{...origin,kind:opts.attacker.kind,refId:opts.attacker.refId}:opts.attacker && listTokens(tt!.mapId).find((token) =>
    token.kind === opts.attacker!.kind && token.refId === opts.attacker!.refId);
  const attacker = opts.attacker && (opts.attacker.kind === 'pc'
    ? getCharacter(opts.attacker.refId) : getMonster(opts.attacker.refId));
  if(!opts.liveResume&&attackerToken&&(!opts.orb||opts.orb.visited.length===0)&&!hasLineOfSight(attackerToken,tt!,getMap(tt!.mapId)?.walls))return false;
  // An orb leap originates at the previous victim; it does not turn its caster.
  if(attackerToken&&!opts.liveResume&&(!opts.orb||opts.orb.visited.length===0))faceTokenToward(opts.sessionId,attackerToken.id,tt!.id);
  const within5 = !!attackerToken && tokensWithin5ft(attackerToken, tt!, getMap(tt!.mapId));
  const spellDistance=attackerToken?tokenDistanceFt(attackerToken,tt!,getMap(tt!.mapId)):Infinity;
  const defender=tt!.kind==='pc'?getCharacter(tt!.refId):getMonster(tt!.refId), spellEval = evaluateAttackContext({ attackerConditions: attacker?.conditions ?? [], targetConditions: defender?.conditions ?? [], attackerEntity: attacker ?? undefined, targetEntity: defender ?? undefined, within5ft: within5, distanceFt: spellDistance, manual: opts.advantage, includeAttackerStances: false }); void spellEval;
  const adv = spellEval.adv ?? attackAdvantage(attacker?combatLabels(attacker.conditions).filter(v=>v.toLowerCase()!=='invisible'||!defender||!seesInvisible(defender,spellDistance)):[],
    t.conditionLabels.filter(v=>v.toLowerCase()!=='invisible'||!attacker||!seesInvisible(attacker,spellDistance)), within5, opts.advantage, targetGivesAdvantage(t.kind, t.refId),opts.attacker?spellAttackDis(opts.attacker.kind,opts.attacker.refId):[]);
  const autoCrit = autoCritFromConditions(t.conditionLabels, within5);
  const luckyD20 = hasHalflingLucky(attacker ?? undefined);
  const { face, detail: d20detail } = opts.liveResume?.fixed ?? withDiceMetadata({label:`${opts.title} — Spell Attack Roll`,...(adv.reasons.length?{advantageReasons:adv.reasons,advantageState:adv.state??'straight'}:{})},()=>rollD20Detail(adv.state, { halflingLucky: luckyD20 }));
  if(!opts.liveResume&&opts.attacker){
    breakInvisibility(opts.attacker.kind,opts.attacker.refId,'making an attack roll');
    consumeAttackerNextAttackEffects(opts.attacker.kind,opts.attacker.refId);
  }
  const fumble = face === 1;
  const condRoll = opts.liveResume
    ? { bonus: opts.liveResume.fixed.condBonus ?? 0, notes: opts.liveResume.fixed.condNotes ?? [] }
    : attacker ? rollBlessBaneBonus(attacker, 'attack') : { bonus: 0, notes: [] };
  const attackTotal = face + opts.attackBonus + condRoll.bonus;
  const isMeleeSpell = opts.isMeleeSpell ?? (/\bmelee\s+spell\s+attack\b/i.test(opts.description ?? '') || ['shocking grasp', 'chill touch', 'vampiric touch', 'flame blade', 'spiritual weapon', "mordenkainen's sword"].includes(abilityKey({ name: opts.linked?.spell ?? opts.title.replace(/\s*\(L\d+\).*|\s*·.*/, '') })));
  const effAttackBonusDetail = `${opts.attackBonusDetail ?? signed(opts.attackBonus)}${condRoll.notes.length ? ` ${condRoll.notes.join(' ')}` : ''}`;
  const effToHitSteps = [
    ...(opts.toHitSteps && opts.toHitSteps.length ? opts.toHitSteps : opts.attackBonus ? [{ label: 'spell', value: opts.attackBonus }] : []),
    ...(condRoll.bonus ? [{ label: condRoll.notes.join(' + ') || 'Bless/Bane', value: condRoll.bonus }] : []),
  ];
  const spellCritThreshold = detectCritThreshold(attacker ?? undefined, undefined, { diceRules: opts.diceRules });
  const natCrit = face >= spellCritThreshold;
  const hit = opts.liveResume?.fixed.hit ?? (face === 20 || natCrit || (!fumble && attackTotal >= t.ac));
  const crit = opts.liveResume?.fixed.crit ?? (hit && (natCrit || !!autoCrit));
  // Ice Knife continues into an area damage pool and saves. Finish each
  // original tray before the next dice request rather than replaying its
  // combined attack/damage log when the entire command commits.
  const linkedArea=!!opts.linked&&spellKey(opts.linked.spell)==='ice knife';
  const attackPresented=!!(linkedArea&&!opts.liveResume&&presentLiveCalculation(
    `spell-attack:${opts.attacker?.refId}:${opts.title}:${tt!.id}`,{
      kind:'attack',title:`${opts.title} — Attack Roll`,attacker:opts.roller,target:t.name,
      d20:face,attackTotal,toHit:effToHitSteps.length?effToHitSteps:[{label:'spell',value:opts.attackBonus}],
      outcome:fumble?'fumble':crit?'crit':hit?'hit':'miss',
    }));
  if(hit&&!opts.liveResume&&attackerToken&&mirrorIntercept(opts.sessionId,attackerToken,tt!,opts.roller)) {
    consumeHitAdvantage(tt!);
    addRollLog(opts.sessionId,{roller:opts.roller,label:'Attack',expr:opts.title,total:attackTotal,detail:`${opts.title} → ${t.name}: Mirror Image duplicate destroyed; no damage.`,reveal:{presentedLive:attackPresented,kind:'attack',attacker:opts.roller,target:t.name,d20:face,attackTotal,toHit:effToHitSteps.length?effToHitSteps:undefined,outcome:'hit',effectOutcome:'Duplicate destroyed — no damage to the caster.'}});
    if(opts.linked&&spellKey(opts.linked.spell)==='ice knife')linkedDamageComplete(opts.sessionId,opts.roller,opts.linked,tt!,0);
    return true;
  }
  const attackRollId = opts.liveResume?.id ?? newId();
  const shield=!opts.liveResume&&hit?shieldGate(opts.sessionId,tt!.kind,tt!.refId,attackTotal,face===20):undefined;
  if(!opts.liveResume&&hit&&opts.attacker&&(shield||(!opts.autoResolveDamage&&isLiveCommand()&&getSessionById(opts.sessionId)?.manualDamage))){
    addRollLog(opts.sessionId,{roller:opts.roller,label:'Attack',expr:opts.title,total:attackTotal,
      detail:`${opts.title} \u2192 ${t.name}: ${d20detail} = ${attackTotal} \u2014 ${crit?'CRIT':'HIT'} \u2014 roll damage` + (crit && autoCrit ? ` · auto-crit (${autoCrit})` : '') + (adv.reasons.length ? ` · ${adv.state ?? 'straight'}: ${adv.reasons.join(', ')}` : ''),
      hideMods:hidesMods(opts.attacker.kind,opts.attacker.refId),
      reveal:{presentedLive:attackPresented,kind:'attack',attacker:opts.roller,target:t.name,d20:face,attackTotal,toHit:effToHitSteps.length?effToHitSteps:undefined,outcome:crit?'crit':'hit'},
      pending:{shield,spellLink:opts.linked,target:{kind:t.kind,refId:t.refId,name:t.name},attacker:opts.attacker,weapon:opts.title,isMeleeAttack:isMeleeSpell,amount:0,crit,dice:[],mods:[],owner:opts.attacker.kind==='pc'?opts.attacker.refId:undefined,sourceRollId:opts.sourceRollId,
        live:{kind:'spell',args:[opts],fixed:{face,detail:d20detail,hit,crit,...(condRoll.notes.length?{condBonus:condRoll.bonus,condNotes:condRoll.notes}:{})}}}
    },attackRollId);return true;
  }
  if(hit&&opts.linked)linkedHit(opts.linked,tt!,attackRollId);
  const dmgType = opts.damageType ? ` ${opts.damageType}` : '';
  let applied = 0;
  let hpNote: RollEntry['hpNote'];
  const notes: string[] = [];
  let dmgFaces = '';
  const revealDice: NonNullable<RollReveal['damageDice']> = [];
  const revealMods: NonNullable<RollReveal['damageMods']> = [];
  const burst=opts.linked&&spellKey(opts.linked.spell)==='sorcerous burst'&&!opts.diceRules?opts.linked:undefined;
  const passiveSpell=detectSpellPassiveRules(attacker??undefined,opts.damageType,{diceRules:opts.diceRules});
  const mergedRules=passiveSpell.mergedRules;
  const ignoresResistance=passiveSpell.ignoresResistance;
  const orbLimit=opts.orb?(opts.orb.maxLeaps??opts.orb.slotLevel):0;
  const orbCanLeap=!!opts.orb&&opts.orb.leapsUsed<orbLimit;
  const hasPoolModifiers=Boolean(
    mergedRules?.exploding||mergedRules?.reroll||mergedRules?.minFace||
    mergedRules?.extraCritWeaponDice||mergedRules?.extraCritDice||
    mergedRules?.matchingDice?.action==='bonus-dice'
  );
  let spellDamageFaces: number[] = [];
  let extraAppliedParts: HpDamagePart[] = [];
  let hadDamageRoll = false;
  if (hit && opts.dice) {
    const resistancesForType = ignoresResistance ? [] : t.resistances;
    if (!burst && hasPoolModifiers) {
      const critExpr = crit ? criticalDiceExpression(opts.dice) : undefined;
      const rolled = rollRuledDamagePool({
        title: opts.title,
        diceExpr: opts.dice,
        critExpr,
        crit,
        damageType: opts.damageType,
        diceRules: mergedRules,
        castingMod: opts.castingMod,
        proficiency: opts.proficiency,
        fastPathLabel: `${opts.title} — Spell Damage`,
      });
      hadDamageRoll = true;
      let dmg = rolled.total;
      dmgFaces = rolled.parts.join('');
      for (const s of rolled.steps) revealDice.push(s);
      spellDamageFaces = rolled.keptFaces.slice();
      if (rolled.notes.length) notes.push(...rolled.notes);
      if (opts.damageBonus?.value) {
        dmg += opts.damageBonus.value;
        revealMods.push(opts.damageBonus);
        dmgFaces += ` ${signed(opts.damageBonus.value)}[${opts.damageBonus.label}]`;
      }
      const mult = damageMultiplier(
        opts.damageType, resistancesForType, t.weaknesses, t.immunities, { magical: true },
      );
      applied = Math.max(0, Math.floor(dmg * mult));
      const how = mult === 0 ? 'immune' : mult < 1 ? 'resisted' : 'vuln';
      if (mult !== 1) revealMods.push({ label: how, value: applied - dmg });
      if (mult !== 1) {
        notes.push(
          mult === 0
            ? `immune (${opts.damageType})`
            : mult < 1
              ? `½ resisted (${opts.damageType})`
              : `×2 vulnerable (${opts.damageType})`,
        );
      } else if (ignoresResistance && damageMultiplier(opts.damageType, t.resistances, [], [], { magical: true }) < 1) {
        notes.push(`Elemental Adept ignores ${opts.damageType} resistance`);
      }
      if (rolled.extraCritTyped) {
        const exType = rolled.extraCritTyped.damageType;
        for (const s of rolled.extraCritTyped.steps) revealDice.push(s);
        const exMult = damageMultiplier(exType, ignoresResistance && exType === opts.damageType?.toLowerCase() ? [] : t.resistances, t.weaknesses, t.immunities, { magical: true });
        const exAmt = Math.floor(rolled.extraCritTyped.total * exMult);
        if (exAmt > 0) {
          applied += exAmt;
          extraAppliedParts.push({ amount: exAmt, damageType: exType });
        }
      }
      if (rolled.matchingBonus) {
        const mbType = rolled.matchingBonus.damageType || opts.damageType;
        for (const s of rolled.matchingBonus.steps) revealDice.push(s);
        const mbMult = damageMultiplier(mbType, ignoresResistance && mbType?.toLowerCase() === opts.damageType?.toLowerCase() ? [] : t.resistances, t.weaknesses, t.immunities, { magical: true });
        const mbAmt = Math.floor(rolled.matchingBonus.total * mbMult);
        if (mbAmt > 0) {
          applied += mbAmt;
          extraAppliedParts.push({ amount: mbAmt, damageType: mbType });
        }
      }
    } else {
      const [first,second]=withDiceMetadata({label:`${opts.title} — Spell Damage`,...(orbCanLeap?{triggerRule:'orb-matches' as const}:burst?{triggerRule:{kind:'sorcerous-burst' as const,used:0,limit:Math.max(0,burst.modifier),queued:0}}:{})},()=>rollDicePool([{expr:opts.dice!},...(crit?[{expr:criticalDiceExpression(opts.dice!),critical:true}]:[])]));
      if (first) {
        hadDamageRoll = true;
        let dmg = first.total;
        dmgFaces = `${opts.dice}[${first.rolls.join(',')}]`;
        revealDice.push({ label: opts.dice, value: first.total, faces: first.rolls });
        if (crit && second) {
          dmg += second.total;
          dmgFaces += ` + [${second.rolls.join(',')}] crit`;
          revealDice.push({ label: 'CRIT', value: second.total, faces: second.rolls, diceExpression:second.expr });
        }
        if(burst){
          for(const bonus of sorcerousBonus(burst,[...first.rolls,...(second?.rolls??[])])){dmg+=bonus.total;revealDice.push({label:'Sorcerous Burst bonus',value:bonus.total,faces:bonus.rolls,diceExpression:bonus.expr});}
        }
        spellDamageFaces = revealDice.flatMap(d => d.faces ?? []);
        if (opts.damageBonus?.value) {
          dmg += opts.damageBonus.value;
          revealMods.push(opts.damageBonus);
          dmgFaces += ` ${signed(opts.damageBonus.value)}[${opts.damageBonus.label}]`;
        }
        const mult = damageMultiplier(
          opts.damageType, resistancesForType, t.weaknesses, t.immunities, { magical: true },
        );
        applied = Math.max(0, Math.floor(dmg * mult));
        const how = mult === 0 ? 'immune' : mult < 1 ? 'resisted' : 'vuln';
        if (mult !== 1) revealMods.push({ label: how, value: applied - dmg });
        if (mult !== 1)
          notes.push(
            mult === 0
              ? `immune (${opts.damageType})`
              : mult < 1
                ? `½ resisted (${opts.damageType})`
                : `×2 vulnerable (${opts.damageType})`,
          );
      }
    }
  }
  const spellDamageAmount=applied;
  const hitDamageParts:HpDamagePart[]=[{amount:spellDamageAmount - extraAppliedParts.reduce((s,p)=>s+p.amount,0),damageType:opts.damageType}, ...extraAppliedParts];
  if (hit && opts.attacker) {
    const mark=markedDamage(opts.attacker.kind,opts.attacker.refId,tt!,crit);
    applied+=mark.amount; hitDamageParts.push(...mark.parts); revealDice.push(...mark.dice); revealMods.push(...mark.mods);
  }
  const orbMinMatch = mergedRules?.matchingDice?.minMatches ?? 2;
  const orbLeapTitle = !opts.orb?.spellName || opts.orb.spellName.trim().toLowerCase() === 'chromatic orb'
    ? 'Orb can leap!'
    : `${opts.orb.spellName} can leap!`;
  const diceTrigger = opts.orb && hit && orbCanLeap
    ? matchingDiceTrigger(spellDamageFaces, orbLeapTitle, orbMinMatch)
    : undefined;
  const deferDamage = !opts.autoResolveDamage && (!!opts.liveResume || !!getSessionById(opts.sessionId)?.manualDamage) && hit && applied > 0 && !!opts.attacker;
  const damagePresented=!!(linkedArea&&hit&&hadDamageRoll&&presentLiveCalculation(
    `spell-damage:${opts.attacker?.refId}:${opts.title}:${tt!.id}`,{
      kind:'damage',title:`${opts.title} — Damage Roll`,attacker:opts.roller,target:t.name,
      outcome:crit?'crit':'hit',damageDice:revealDice,damageMods:revealMods,
      damage:applied,damageType:opts.damageType,
    }));
  consumeHitAdvantage(tt!);
  const agathysBeforeHit = hit && !deferDamage
    ? captureAgathysBeforeHit(isMeleeSpell, t.kind, t.refId, !!opts.attacker)
    : undefined;
  if (applied > 0 && !deferDamage) {
    hpNote = applyDamageNoted(t.kind, t.refId, applied, opts.damageType, opts.attacker, crit, attackRollId, opts.title, hitDamageParts,opts.impact);
    noteConcentration(opts.sessionId, t.kind, t.refId, applied);
  }
  if (hit && !deferDamage && agathysBeforeHit) {
    maybeTriggerArmorOfAgathys(opts.sessionId, t.kind, t.refId, opts.attacker, isMeleeSpell, agathysBeforeHit);
  }
  if (hit && !deferDamage && opts.onHitCustomEffect && opts.attacker && hasActiveCustomEffect(opts.onHitCustomEffect.customEffect)) {
    const dest = opts.onHitCustomEffect.customEffect.target === 'self' ? opts.attacker : { kind: t.kind, refId: t.refId };
    const ceRes = applyCustomSpellEffectToEntity({
      sessionId: opts.sessionId,
      casterKind: opts.attacker.kind,
      casterId: opts.attacker.refId,
      spellName: opts.onHitCustomEffect.spellName,
      castLevel: opts.onHitCustomEffect.castLevel,
      castId: opts.onHitCustomEffect.castId,
      concentration: opts.onHitCustomEffect.concentration,
      dc: opts.onHitCustomEffect.dc,
      targetKind: dest.kind,
      targetRefId: dest.refId,
      customEffect: opts.onHitCustomEffect.customEffect,
      visualRollId: attackRollId,
    });
    if (ceRes.appliedLabel) notes.push(ceRes.appliedLabel);
    if (ceRes.curedLabels.length) notes.push(`cured ${ceRes.curedLabels.join(', ')}`);
  }
  if (hit && !deferDamage && mergedRules?.matchingDice?.action === 'effect' && mergedRules.matchingDice.effect) {
    const mRule = mergedRules.matchingDice;
    const minM = Math.max(2, mRule.minMatches ?? 2);
    const counts = new Map<number, number>();
    for (const f of spellDamageFaces) counts.set(f, (counts.get(f) ?? 0) + 1);
    if ([...counts.values()].some((c) => c >= minM)) {
      const mDc = attacker
        ? 8 + (opts.proficiency ?? profBonusFor({ stats: attacker.stats, level: attacker.level, isMonster: opts.attacker?.kind === 'monster' })) + (opts.castingMod ?? 0)
        : 12;
      let applyMatchedFx = true;
      if (mRule.effectSave) {
        const ab = mRule.effectSave.toUpperCase();
        const tgtTok = tt!;
        const tgtEnt = t.kind === 'pc' ? getCharacter(t.refId) : getMonster(t.refId);
        const autoFail = saveAutoFail(t.conditionLabels, ab);
        if (autoFail) {
          applyMatchedFx = true;
          notes.push(`${mRule.label || 'Matching effect'}: auto-failed ${ab} save`);
        } else {
          const prof = t.saveProficiencies.some((s) => s.trim().toUpperCase() === ab);
          const sAdv = saveAdvantage(t.conditionLabels, ab, undefined, strFeatureAdv(t.kind, t.refId, ab));
          const sb = saveBonus(t, ab);
          const cond = tgtEnt ? rollBlessBaneBonus(tgtEnt, 'save') : { bonus: 0, notes: [] };
          const sOut = rollSavingThrow(t.c, ab, mDc, sAdv.state, prof, `${mRule.label || opts.title} — ${ab} Saving Throw`, { halflingLucky: hasHalflingLucky(tgtEnt ?? undefined) });
          const total = sOut.total + sb.add + cond.bonus;
          const pass = total >= mDc;
          applyMatchedFx = !pass;
          notes.push(`${mRule.label || 'Match'}: ${tgtTok ? t.name : 'target'} ${ab} save ${total} vs DC ${mDc} (${pass ? 'PASS' : 'FAIL'})`);
        }
      }
      const matchedFx = mRule.effect;
      if (applyMatchedFx && opts.attacker && matchedFx && hasActiveCustomEffect(matchedFx)) {
        const dest = matchedFx.target === 'self' ? opts.attacker : { kind: t.kind, refId: t.refId };
        const ceRes = applyCustomSpellEffectToEntity({
          sessionId: opts.sessionId,
          casterKind: opts.attacker.kind,
          casterId: opts.attacker.refId,
          spellName: mRule.label || opts.title,
          castId: newId(),
          concentration: false,
          dc: mDc,
          targetKind: dest.kind,
          targetRefId: dest.refId,
          customEffect: matchedFx,
          visualRollId: attackRollId,
        });
        if (ceRes.appliedLabel) notes.push(ceRes.appliedLabel);
      }
    }
  }
  const result = hit ? (crit ? 'HIT — CRIT' : 'HIT') : 'MISS';
  addRollLog(opts.sessionId, {
    roller: opts.roller,
    label: 'Attack',
    expr: opts.title,
    total: attackTotal,
    detail:
      `${opts.title} → ${t.name}: ${d20detail} ${effAttackBonusDetail} = ${attackTotal} vs AC ${t.ac} — ${result}` +
      (deferDamage ? ' — roll damage' : hit && opts.dice ? `, ${applied}${dmgType} dmg [${dmgFaces}]` : '') +
      (notes.length ? ` · ${notes.join(', ')}` : '') +
      (adv.reasons.length ? ` · ${adv.state ?? 'straight'}: ${adv.reasons.join(', ')}` : '') +
      (crit && autoCrit ? ` · auto-crit (${autoCrit})` : ''),
    description: opts.description,
    hpNote,
    reveal: {
      presentedLive:linkedArea&&(!!opts.liveResume||attackPresented)&&(!hit||!hadDamageRoll||damagePresented),
      kind: 'attack',
      d20: face,
      toHit: effToHitSteps,
      attackTotal,
      outcome: fumble ? 'fumble' : crit ? 'crit' : hit ? 'hit' : 'miss',
      attacker: opts.roller,
      target: t.name,
      ...(!deferDamage&&diceTrigger?{diceTrigger,damageDice:revealDice,damageMods:revealMods,damage:applied,damageType:opts.damageType}:{}),
      ...(hit && applied > 0 && !deferDamage
        ? { damageDice: revealDice, damageMods: revealMods, damage: applied, damageType: opts.damageType }
        : {}),
    },
    ...(opts.orb && opts.attacker ? {apply: {
      amount: 0, dc: 0, dice: opts.dice, damageType: opts.damageType,
      attack: {attacker: opts.attacker, bonus: opts.attackBonus, bonusDetail: opts.attackBonusDetail, toHitSteps: opts.toHitSteps},
      ...(opts.attacker.kind === 'pc' ? {owner: opts.attacker.refId} : {}),
      orb: {...opts.orb, initial: false, origin: {mapId: tt!.mapId, x: tt!.x, y: tt!.y, widthFt: tt!.widthFt, miniatureWidthFt: tt!.miniatureWidthFt},
        visited: [...opts.orb.visited, `${tt!.kind}:${tt!.refId}`],
        matches: spellDamageFaces.filter((v, _, faces) => faces.filter((f) => f === v).length >= orbMinMatch),
        available: hit && orbCanLeap &&
          spellDamageFaces.some((v, _, faces) => faces.filter((f) => f === v).length >= orbMinMatch),
      },
    }} : {}),
    hideMods: opts.attacker ? hidesMods(opts.attacker.kind, opts.attacker.refId) : false,
    ...(deferDamage && opts.attacker ? {
      pending: {
        spellLink:opts.linked, spellDamageAmount, damagePresented,
        ...(opts.impact?{impact:opts.impact}:{}),
        ...(opts.sourceRollId ? { sourceRollId: opts.sourceRollId } : {}),
        target: { kind: t.kind, refId: t.refId, name: t.name },
        attacker: opts.attacker,
        weapon: opts.title,
        isMeleeAttack: isMeleeSpell,
        amount: applied,
        damageParts: hitDamageParts,
        damageType: opts.damageType,
        crit,
        dice: revealDice,
        mods: revealMods,
        ...(diceTrigger?{diceTrigger}:{}),
        ...(opts.onHitCustomEffect ? {
          customEffect: opts.onHitCustomEffect.customEffect,
          customEffectMeta: {
            spellName: opts.onHitCustomEffect.spellName,
            castLevel: opts.onHitCustomEffect.castLevel,
            castId: opts.onHitCustomEffect.castId,
            concentration: opts.onHitCustomEffect.concentration,
            dc: opts.onHitCustomEffect.dc,
          },
        } : {}),
        ...(opts.attacker.kind === 'pc' ? { owner: opts.attacker.refId } : {}),
      },
    } : {}),
  }, attackRollId);
  if(opts.linked){
    if(!hit&&spellKey(opts.linked.spell)==="melf's acid arrow"){
      const splash=rollDice(opts.dice!)!,amount=Math.floor(Math.floor(splash.total/2)*damageMultiplier('acid',t.resistances,t.weaknesses,t.immunities,{magical:true}));
      const id=newId(),hpNote=applyDamageNoted(t.kind,t.refId,amount,'acid',opts.attacker,false,id,opts.title);noteConcentration(opts.sessionId,t.kind,t.refId,amount);
      addRollLog(opts.sessionId,{roller:opts.roller,label:'Acid Arrow — Miss Splash',expr:splash.expr,total:amount,hpNote,detail:`${t.name}: missed arrow splashes for ${amount} Acid damage; no delayed damage.`,reveal:{kind:'damage',title:'Acid Arrow — Miss Splash',attacker:opts.roller,target:t.name,outcome:'none',damage:amount,damageType:'acid',damageDice:[{label:splash.expr,value:splash.total,faces:splash.rolls,diceExpression:splash.expr}],damageMods:[{label:'Half on a miss and Acid defense',value:amount-splash.total}]}},id);
    }
    if(!deferDamage)linkedDamageComplete(opts.sessionId,opts.roller,opts.linked,tt!,spellDamageAmount,attackRollId);
  }
  if (!hit && attackerToken && !opts.originTokenId && /\bmelee(?: spell| weapon)? attack\b/i.test(opts.description ?? ''))
    createRiposteOpportunity(opts.sessionId, tt!, attackerToken);
  return true;
}

/**
 * Resolve a character-sheet spell/ability roll authoritatively and log it.
 * Spell attack bonus / save DC are derived from the caster; damage/heal dice are
 * upcast by the chosen slot level (cantrips scale by caster level). Returns false
 * for purely descriptive entries (no roll). An attack-roll spell with a
 * `targetTokenId` rolls vs that token's AC and auto-applies typed damage.
 */
/**
 * Roll a 5e death saving throw for a downed PC (0 HP). 10+ is a success, under 10
 * a failure; a natural 20 revives at 1 HP; a natural 1 is two failures. Three
 * successes stabilizes (saves reset); three failures is death. Logs the result.
 */
/**
 * Resolve a rich sheet spell/ability (PC or monster — ONE shared body, since the
 * merge of the legacy free-text action system). Only the numbers differ by kind:
 * - PC: spell attack/DC from the sheet (casting mod + proficiency by LEVEL,
 *   `spellSaveDC`); spell slots are spent by the caller (socketHandlers).
 * - Monster: proficiency by CR (`profBonusFor`) + best of INT/WIS/CHA; an
 *   explicit `roll.dc` (from the stat block) wins over the derived DC; no slots.
 * Targeted attack rolls resolve vs the token's AC with typed auto-damage;
 * save/damage rolls carry the "Apply damage" payload (or apply immediately when
 * fired at a single target from the floating menu).
 */
function resolveSheetAbilityFor(
  sessionId: string,
  roller: string,
  kind: TokenKind,
  // PCs arrive as a full-character spread, so feat/equipped-item modifiers
  // (`modifiers`/`items`) ride along for the flat attack-roll extra; monsters
  // simply have neither.
  entity: { id: string; stats: Record<string, number>; level: number; className?: string; subclass?: string; leveling?: Character['leveling']; sheetAbilities?: SheetAbility[] } & ModSource,
  ability: SheetAbility,
  castLevel?: number,
  advantage?: Advantage,
  targetTokenId?: string,
  damageTypeChoice?: string,
  area?:SpellAreaPlacement, targetTokenIds?:string[],
  choiceWord?: string,
  rollOpts?: { freeCast?: boolean; autoResolveDamage?: boolean; fromTriggeredSpell?: boolean },
): boolean {
  // Validate before concentration, rolls, HP changes or the caller's slot spend.
  if (targetTokenId && !spellTarget(sessionId, targetTokenId)) return false;
  if (targetTokenIds?.length) {
    for (const tid of targetTokenIds) {
      if (!spellTarget(sessionId, tid)) return false;
      const target = getToken(tid)!;
      const source = listTokens(target.mapId).find(t => t.kind === kind && t.refId === entity.id);
      if (source && !hasLineOfSight(source, target, getMap(target.mapId)?.walls)) return false;
    }
  }
  if(targetTokenId){
    const target=getToken(targetTokenId)!;
    const source=listTokens(target.mapId).find(t=>t.kind===kind&&t.refId===entity.id);
    if(source&&!hasLineOfSight(source,target,getMap(target.mapId)?.walls))return false;
  }
  if (targetTokenId && spellControlTargetError(sessionId, ability, targetTokenId)) return false;
  if (targetTokenIds?.some(tid => spellControlTargetError(sessionId, ability, tid))) return false;
  if(ability.type==='spell'&&partySpell(ability)!=='shield'&&partySpell(ability)!=='misty step')breakInvisibility(kind,entity.id,'casting a spell');
  const linkedProfile=linkedSpellProfile(ability),reuse=(ability as SheetAbility&{linkedReuse?:string}).linkedReuse;
  const linkedContext:LinkedSpellContext|undefined=linkedProfile?{spell:ability.name,abilityId:ability.id,casterKind:kind,casterId:entity.id,castLevel:castLevel??linkedProfile.level,
    dc:ability.roll?.dc??(8+(kind==='pc'?proficiencyBonus(entity.level):profBonusFor({stats:entity.stats,level:entity.level,isMonster:true}))+spellcastingMod(entity.stats,spellcastingKeyFor(entity,ability))),modifier:spellcastingMod(entity.stats,spellcastingKeyFor(entity,ability))}:undefined;
  if(linkedProfile&&linkedContext){
    const key=spellKey(ability.name),target=targetTokenId?spellTarget(sessionId,targetTokenId):null;
    if(linkedProfile.kind==='mirror'){
      spellCondition(linkedContext,kind,entity.id,'Mirror Image',{duplicates:3});
      queueSpellImpact(sessionId,kind,entity.id,'Mirror Image');
      addRollLog(sessionId,{roller,label:'Mirror Image',expr:'Mirror Image',total:0,detail:'Three illusory duplicates appear. A hit rolls one d6 per remaining duplicate; any 3+ destroys one duplicate instead of damaging the caster.'});return true;
    }
    if(linkedProfile.kind==='mixed'){mixedSpellDamage(sessionId,roller,linkedContext);return true;}
    if(['repeat','heat'].includes(linkedProfile.kind)){
      if(key==='spiritual weapon'&&!reuse){
        const mapId=getSessionById(sessionId)?.activeMapId,actor=mapId&&listTokens(mapId).find(t=>t.kind===kind&&t.refId===entity.id);
        if(!actor||!mapId)return false;
        const point=target??actor;
        if(spiritualWeaponPlacementError(sessionId,kind,entity.id,mapId,point.x,point.y))return false;
        summonSpiritualWeapon(linkedContext,ability,mapId,point.x,point.y);return true;
      }
      if(!target&&key!=='flame blade'&&!(key==='call lightning'&&area))return false;
      if(!reuse)startSpellUse(linkedContext,ability,targetTokenId);
      if(key==='flame blade'&&!reuse){
        const ready=(kind==='pc'?getCharacter(entity.id):getMonster(entity.id))!.conditions.find(c=>c.combatEffect?.abilityId===ability.id&&!c.isConcentration)!;
        setCondition(kind,entity.id,{...ready,combatEffect:{...ready.combatEffect!,lastUseTurn:undefined}});
        queueSpellImpact(sessionId,kind,entity.id,'Flame Blade');
        addRollLog(sessionId,{roller,label:'Flame Blade',expr:'Flame Blade',total:0,detail:'Flame Blade created. Use its Magic action attack while concentrating; no additional slot is spent.'});return true;
      }
      if(key==='heat metal'){heatMetalDamage(sessionId,roller,linkedContext,target!);return true;}
      if(key==='call lightning'){
        if(area){const d=withDiceMetadata({label:'Call Lightning — Lightning Damage'},()=>rollDice(`${linkedContext.castLevel}d10`))!;
          addRollLog(sessionId,{roller,label:ability.name,expr:ability.name,total:d.total,detail:d.detail,
            apply:{amount:d.total,dc:linkedContext.dc,save:'DEX',saveDamage:'half',damageType:'lightning',targetMode:'multiple',owner:kind==='pc'?entity.id:undefined},
            reveal:{kind:'damage',title:'Call Lightning — Lightning Damage',attacker:ability.name,outcome:'none',damage:d.total,damageType:'lightning',damageDice:[{label:'lightning',value:d.total,faces:d.rolls,diceExpression:d.expr}]}});
        }else resolveSpellArea(sessionId,roller,linkedContext,target!,5,`${linkedContext.castLevel}d10`,'lightning','DEX');return true;
      }
    }
  }
  const party=partySpell(ability);
  if(party==='shield'||party==='misty step')return false; // Reaction/destination workflows only.
  if(party==='pass without trace'){
    if(!area)return false;
    const effect=timedConcentration(kind,entity.id,'Pass without Trace',600,castLevel??2);
    if(!effect)return false;
    const caster=kind==='pc'?getCharacter(entity.id):getMonster(entity.id);
    const c=caster!.conditions.find(c=>c.id===effect.castId)!;
    const recipients=listTokens(area.mapId).filter(t=>area.selected?.includes(t.id)).map(t=>({kind:t.kind,refId:t.refId}));
    if(!recipients.some(t=>t.kind===kind&&t.refId===entity.id))recipients.push({kind,refId:entity.id});
    setCondition(kind,entity.id,{...c,combatEffect:{...c.combatEffect!,auraRecipients:recipients}});
    queueSpellImpact(sessionId,kind,entity.id,'Pass without Trace');
    addRollLog(sessionId,{roller,label:'Pass without Trace',expr:'Pass without Trace',total:0,detail:'Chosen creatures gain +10 Stealth and leave no tracks while in the caster?s 30 ft emanation. Concentration, up to 1 hour.'});
    return true;
  }
  if (combatSpell(ability)) {
    return castCombatSpell(sessionId, roller, kind, entity.id, ability, castLevel, targetTokenId, targetTokenIds, choiceWord).ok;
  }
  const support = spellCombatSupport(ability);
  if (support?.manualCastOnly && !linkedProfile && !isCanonicalBlessOrBaneProfile(ability)) {
    // A catalogue formula is not safe merely because it has dice. Record the
    // casting intent without interpreting temporary HP, a curse, mixed damage,
    // or an older-edition roll as ordinary damage/healing. The caller still
    // spends the selected slot; neither this path nor the log alters the sheet.
    const concentrating = isConcentrationSpell(ability);
    if (concentrating) setConcentration(kind, entity.id, ability.name);
    setLastAttackRole(kind, entity.id, 'caster');
    const token = targetTokenId ? getToken(targetTokenId) : null;
    const target = token ? token.kind === 'pc' ? getCharacter(token.refId) : getMonster(token.refId) : null;
    const caster = kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id);
    const cast = (ability.level ?? 0) > 0 ? ` (level ${castLevel ?? ability.level})` : '';
    addRollLog(sessionId, {
      roller, label: ability.name, expr: ability.name, total: 0,
      detail: `${caster?.name ?? roller}: ${ability.name}${cast}${target ? ` → ${target.name}` : ''} — cast${concentrating ? ', now concentrating' : ''}. Manual effect: ${support.manual[0] ?? 'Resolve its effects with the DM.'}`,
      description: ability.description || undefined,
    });
    return true;
  }
  if (hitFeature(ability)) return false; // Offered only on a qualifying hit.
  if (markSpell(ability)) return castMark(sessionId,kind,entity.id,ability,targetTokenId,castLevel ?? 1,false,damageTypeChoice);
  const isAgathys = isCanonicalArmorOfAgathysProfile(ability);
  if (isCanonicalAidProfile(ability)) {
    const slotLvl = Math.max(2, castLevel ?? 2);
    const bonus = 5 * (slotLvl - 1);
    const chosenIds = targetTokenIds?.length ? targetTokenIds : targetTokenId ? [targetTokenId] : [];
    if (chosenIds.length > 3) return false;
    const recipients: { kind: TokenKind; refId: string; name: string }[] = [];
    const seen = new Set<string>();
    const activeMapId = getSessionById(sessionId)?.activeMapId;
    const casterTok = activeMapId ? listTokens(activeMapId).find(t => t.kind === kind && t.refId === entity.id) : undefined;
    if (chosenIds.length) {
      for (const tid of chosenIds) {
        const tok = spellTarget(sessionId, tid);
        const rec = tok && (tok.kind === 'pc' ? getCharacter(tok.refId) : getMonster(tok.refId));
        if (!tok || !rec || isDeadEntity(tok.kind, rec) || (tok.kind === 'monster' && (rec as Monster).objectKind)) return false;
        if (casterTok && casterTok.mapId === tok.mapId) {
          const map = getMap(tok.mapId);
          if (map && !tokensWithinDistanceFt(casterTok, tok, 30, map)) return false;
        }
        const entKey = `${tok.kind}:${tok.refId}`;
        if (seen.has(entKey)) return false;
        seen.add(entKey);
        recipients.push({ kind: tok.kind, refId: tok.refId, name: rec.name });
      }
    } else {
      const selfEnt = kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id);
      if (!selfEnt || isDeadEntity(kind, selfEnt) || (kind === 'monster' && (selfEnt as Monster).objectKind)) return false;
      recipients.push({ kind, refId: entity.id, name: selfEnt.name });
    }
    const rollId = newId();
    for (const rec of recipients) {
      applyAidBuff(rec.kind, rec.refId, bonus, {
        id: newId(),
        label: `Aid (+${bonus} HP)`,
        aura: 'green',
        isConcentration: false,
        customText: `+${bonus} maximum and current HP for 8 hours.`,
        combatEffect: {
          casterKind: kind,
          casterId: entity.id,
          spell: 'Aid',
          castLevel: slotLvl,
          aidMaxHpBonus: bonus,
          expiresAt: Date.now() + 8 * 3600_000,
        },
      }, rollId);
    }
    setLastAttackRole(kind, entity.id, 'caster');
    const upcastNote = slotLvl > 2 ? ` (L${slotLvl})` : '';
    addRollLog(sessionId, {
      roller,
      label: 'Aid',
      expr: `Aid${upcastNote}`,
      total: bonus,
      detail: `Aid${upcastNote} → ${recipients.map(r => r.name).join(', ')}: +${bonus} maximum and current HP (8 hours; maximum HP restores when ended).`,
      description: ability.description || undefined,
    }, rollId);
    return true;
  }
  const blessOrBane = isCanonicalBlessOrBaneProfile(ability);
  if (blessOrBane) {
    const chosenIds = targetTokenIds?.length ? targetTokenIds : targetTokenId ? [targetTokenId] : [];
    const slotLvl = Math.max(1, castLevel ?? 1);
    const maxTargets = 3 + (slotLvl - 1);
    if (chosenIds.length > maxTargets) return false;
    const seen = new Set<string>();
    const activeMapId = getSessionById(sessionId)?.activeMapId;
    const casterTok = activeMapId ? listTokens(activeMapId).find(t => t.kind === kind && t.refId === entity.id) : undefined;
    const recipients: { tok: Token; name: string }[] = [];
    for (const tid of chosenIds) {
      const tok = spellTarget(sessionId, tid);
      const rec = tok && (tok.kind === 'pc' ? getCharacter(tok.refId) : getMonster(tok.refId));
      if (!tok || !rec || rec.curHp <= 0 || isDeadEntity(tok.kind, rec) || (tok.kind === 'monster' && (rec as Monster).objectKind)) return false;
      if (casterTok && casterTok.mapId === tok.mapId) {
        const map = getMap(tok.mapId);
        if (map && !tokensWithinDistanceFt(casterTok, tok, 30, map)) return false;
      }
      const entKey = `${tok.kind}:${tok.refId}`;
      if (seen.has(entKey)) return false;
      seen.add(entKey);
      recipients.push({ tok, name: rec.name });
    }
    const effect = timedConcentration(kind, entity.id, ability.name, 10, slotLvl);
    if (!effect) return false;
    setLastAttackRole(kind, entity.id, 'caster');
    const upcastNote = slotLvl > 1 ? ` (L${slotLvl})` : '';
    const casterName = (kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id))?.name ?? roller;
    if (blessOrBane === 'bless') {
      for (const { tok } of recipients) {
        setCondition(tok.kind, tok.refId, {
          id: newId(),
          label: 'Bless (+1d4)',
          aura: 'green',
          isConcentration: false,
          customText: '+1d4 to attack rolls and saving throws while concentrating.',
          combatEffect: { ...effect, concentration: true },
        });
        queueSpellImpact(sessionId, tok.kind, tok.refId, 'Bless');
      }
      addRollLog(sessionId, {
        roller,
        label: 'Bless',
        expr: `Bless${upcastNote}`,
        total: 0,
        detail: recipients.length
          ? `Bless${upcastNote} → ${recipients.map(r => r.name).join(', ')}: +1d4 to attack rolls and saving throws while concentrating (up to 1 minute).`
          : `${casterName}: Bless${upcastNote} — cast, now concentrating (+1d4 to attack rolls and saving throws for up to ${maxTargets} creatures).`,
        description: ability.description || undefined,
      });
      return true;
    }
    const castingAbil = kind === 'pc' ? spellcastingKeyFor(entity, ability) : undefined;
    const profB = kind === 'pc' ? proficiencyBonus(entity.level || 1) : profBonusFor({ stats: entity.stats, level: entity.level, isMonster: true });
    const baneDc = kind === 'pc' ? spellSaveDC(entity.level, entity.stats, castingAbil) : 8 + profB + spellcastingMod(entity.stats, castingAbil);
    const baneEntry = addRollLog(sessionId, {
      roller,
      label: 'Bane',
      expr: `Bane${upcastNote}`,
      total: 0,
      detail: recipients.length
        ? `Bane${upcastNote}: ${recipients.map(r => r.name).join(', ')} make DC ${baneDc} CHA saves; failure subtracts 1d4 from attack rolls and saving throws while concentrating.`
        : `Bane${upcastNote}: choose up to ${maxTargets} creature(s) within 30 ft for DC ${baneDc} CHA saves; failure subtracts 1d4 from attack rolls and saving throws while concentrating.`,
      description: ability.description || undefined,
      apply: {
        amount: 0,
        dc: baneDc,
        save: 'CHA',
        saveDamage: 'none',
        targetMode: 'multiple',
        maxTargets,
        ...(kind === 'pc' ? { owner: entity.id } : {}),
        effect: { ...effect, condition: 'Bane (-1d4)', durationRounds: 10 },
      },
    });
    for (const tid of chosenIds) resolveForcedSave(sessionId, baneEntry.id, tid);
    return true;
  }
  if (isCanonicalHasteProfile(ability)) {
    const target = targetTokenId ? spellTarget(sessionId, targetTokenId) : undefined;
    if (!target) return false;
    const recipient=target.kind==='pc'?getCharacter(target.refId):getMonster(target.refId);
    if (!recipient || recipient.curHp <= 0 || isDeadEntity(target.kind, recipient) ||
        (target.kind === 'monster' && (recipient as Monster).objectKind)) return false;
    // Recasting on another creature replaces this caster's previous linked buff.
    const effect = timedConcentration(kind, entity.id, 'Haste',10,castLevel??3);
    if(!effect) return false;
    setCondition(target.kind, target.refId, {
      id:newId(), label:'Haste', aura:'green', isConcentration:false,
      combatEffect:{...effect, concentration:true},
    });
    setLastAttackRole(kind,entity.id,'caster');
    addRollLog(sessionId,{roller,label:'Haste',expr:'Haste',total:0,
      detail:`Haste \u2192 ${recipient.name}: +2 AC, doubled speed, Dexterity-save advantage, and one restricted extra action while concentrating (up to 1 minute).`});
    return true;
  }
  const rawKey = abilityKey(ability);
  const isCanonicalSpell = ability.type === 'spell' && ability.source !== 'custom' && ability.executionProfile !== 'manual';
  const isFaerieFire = isCanonicalSpell && rawKey === 'faerie fire' && ability.level === 1 && !ability.roll;
  const isEntangle = isCanonicalSpell && rawKey === 'entangle' && ability.level === 1 && !ability.roll;
  const isSlow = isCanonicalSpell && rawKey === 'slow' && ability.level === 3 && !ability.roll;
  const isHideousLaughter = automatedSingleTargetControl(ability) === "tasha's hideous laughter" && !ability.roll;
  const isBlindnessDeafness = automatedSingleTargetControl(ability) === 'blindness/deafness' && !ability.roll;
  const normFormula = (v?: string) => (v ?? '').replace(/\s/g, '').toLowerCase();
  const isViciousMockery = isCanonicalSpell && rawKey === 'vicious mockery' && ability.level === 0 &&
    ability.roll?.kind === 'save' && normFormula(ability.roll.dice) === '1d6' && normFormula(ability.roll.scaleDice) === '1d6' &&
    ability.roll.save?.toUpperCase() === 'WIS' && ability.roll.damageType?.trim().toLowerCase() === 'psychic' &&
    (!ability.roll.saveDamage || ability.roll.saveDamage === 'none') && (!ability.roll.targetMode || ability.roll.targetMode === 'single') &&
    (ability.roll.baseLevel === undefined || ability.roll.baseLevel === 0);
  const isArmsOfHadar = isCanonicalSpell && rawKey === 'arms of hadar' && ability.level === 1 &&
    ability.roll?.kind === 'save' && normFormula(ability.roll.dice) === '2d6' && normFormula(ability.roll.scaleDice) === '1d6' &&
    ability.roll.save?.toUpperCase() === 'STR' && ability.roll.damageType?.trim().toLowerCase() === 'necrotic' &&
    (!ability.roll.saveDamage || ability.roll.saveDamage === 'half') && (!ability.roll.targetMode || ability.roll.targetMode === 'multiple') &&
    (ability.roll.baseLevel === undefined || ability.roll.baseLevel === 1);
  const isHarm = isCanonicalSpell && rawKey === 'harm' && ability.level === 6 &&
    ability.roll?.kind === 'save' && normFormula(ability.roll.dice) === '14d6' && !ability.roll.scaleDice &&
    ability.roll.save?.toUpperCase() === 'CON' && ability.roll.damageType?.trim().toLowerCase() === 'necrotic' &&
    (!ability.roll.saveDamage || ability.roll.saveDamage === 'half') && (!ability.roll.targetMode || ability.roll.targetMode === 'single') &&
    (ability.roll.baseLevel === undefined || ability.roll.baseLevel === 6);
  const isCanonicalHeal = isCanonicalSpell && rawKey === 'heal' && ability.level === 6 &&
    ability.roll?.kind === 'heal' && normFormula(ability.roll.dice) === '70' && normFormula(ability.roll.scaleDice) === '10' &&
    (!ability.roll.healingBonus || ability.roll.healingBonus === 'none') &&
    (ability.roll.baseLevel === undefined || ability.roll.baseLevel === 6) &&
    (!ability.roll.damageType || ability.roll.damageType.trim().toLowerCase() === 'healing');
  const holdPerson = automatedHoldPerson(ability);
  const needsControlConc = !!(holdPerson || party === 'hypnotic pattern' || (spellKey(ability.name) === 'phantasmal killer' && linkedProfile) || isFaerieFire || isEntangle || isSlow || isHideousLaughter);
  const controlEffect = needsControlConc ? timedConcentration(kind, entity.id, ability.name, 10, castLevel ?? ability.level) : undefined;
  if ((holdPerson || party === 'hypnotic pattern' || isFaerieFire || isEntangle || isSlow || isHideousLaughter) && !controlEffect) return false;
  ability = effectiveSheetAbility(ability, castLevel);
  const damageTypes = spellDamageTypeChoices(ability, castLevel);
  if (damageTypes.length) {
    const selected = damageTypeChoice?.trim().toLowerCase();
    if (!selected || !damageTypes.includes(selected)) return false;
    ability = { ...ability, roll: { ...ability.roll!, damageType: selected } };
  }
  // Casting a concentration spell starts concentration on the caster (replacing
  // any prior one). This fires even for a buff with no damage roll.
  let concCondId: string | undefined;
  if (isConcentrationSpell(ability) && !controlEffect && !linkedProfile) {
    const { changed } = setConcentration(kind, entity.id, ability.name);
    concCondId = (kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id))?.conditions.find(c => c.isConcentration)?.id;
    if (!ability.roll) {
      setLastAttackRole(kind, entity.id, 'caster');
      if (changed)
        addRollLog(sessionId, {
          roller,
          label: ability.name,
          expr: ability.name,
          total: 0,
          detail: `${ability.name}: cast — now concentrating`,
          description: ability.description || undefined,
        });
      return true;
    }
  }
  const roll = ability.roll;
  if (!roll) return false;
  // Casting a spell/ability makes this creature read as a caster on its badge.
  setLastAttackRole(kind, entity.id, 'caster');
  const { stats, level } = entity;
  const castingAbility = kind === 'pc' ? spellcastingKeyFor(entity, ability) : roll.castingAbility;
  const damageBonus = roll.damageBonus === 'spellcasting'
    ? {label:`${castingAbility ?? 'Spellcasting'} modifier`, value:spellcastingMod(stats, castingAbility)} : undefined;
  const prof =
    kind === 'pc'
      ? proficiencyBonus(level || 1)
      : profBonusFor({ stats, level, isMonster: true });
  const casterLevel = kind === 'monster' ? roll.crCasterLevel ?? level : level;
  // PC save DC derives from the sheet; an explicit override (or monster CR DC) wins.
  const dc = Number.isFinite(roll.dc) ? roll.dc! : kind === 'pc'
    ? spellSaveDC(level, stats, castingAbility)
    : 8 + prof + spellcastingMod(stats, castingAbility);
  const dice = effectiveDice(roll, { castLevel, casterLevel });
  const customEffectActive = hasActiveCustomEffect(roll.customEffect);
  const effectiveDmgDice = customEffectActive && dice.trim() === '0' ? '' : dice;
  const customEffectCastId = concCondId ?? controlEffect?.castId ?? newId();
  const customEffectMeta = customEffectActive ? {
    spellName: ability.name,
    castLevel,
    castId: customEffectCastId,
    concentration: isConcentrationSpell(ability),
    dc,
  } : undefined;
  const dmgType = roll.damageType ? ` ${roll.damageType}` : '';
  const upcast =
    (roll.baseLevel ?? 0) >= 1 && castLevel && castLevel > (roll.baseLevel ?? 1)
      ? ` (L${castLevel})`
      : '';
  const title = `${ability.name}${upcast}`;

  // Auto-hit split projectiles (Magic Missile) and self-heals have no single aim.
  // Targeted attack spells turn in resolveTargetedSpellAttack, including each ray.
  if(targetTokenId&&roll.kind!=='attack'&&roll.healTarget!=='self'&&roll.customEffect?.target!=='self'&&spellInstanceCount(roll,castLevel,casterLevel)===0&&((dice&&isValidDiceExpression(dice))||customEffectActive||roll.kind==='save')){
    const target=getToken(targetTokenId);
    const caster=target&&listTokens(target.mapId).find(t=>t.kind===kind&&t.refId===entity.id);
    if(caster)faceTokenToward(sessionId,caster.id,targetTokenId);
  }
  if (roll.kind === 'attack') {
    const base = Number.isFinite(roll.attackBonus)
      ? {
          bonus: roll.attackBonus!,
          detail: `${signed(roll.attackBonus!)}[${kind === 'monster' ? 'CR-scaled' : 'override'}]`,
          parts: [{ label: kind === 'monster' ? 'CR-scaled' : 'override', value: roll.attackBonus! }],
        }
      : spellAttackBonusDetail(stats, prof, castingAbility);
    // Flat attack-roll bonus from feats / equipped items ({kind:'attack'} covers
    // every attack roll — weapon attacks fold it in via resolveAttack).
    const extra = attackExtra(entity);
    const bonus = base.bonus + extra.total;
    const bonusDetail =
      base.detail +
      extra.parts.map((p) => ` ${signed(p.value)}[${p.source}]`).join('');
    // Each modifier as its own reveal step (casting mod, proficiency, then any
    // feat/item extras), so the animation adds them separately — not one "+7".
    const toHitSteps = [
      ...base.parts,
      ...extra.parts.map((p) => ({ label: p.source, value: p.value })),
    ];
    const orbSpell = ability.name.trim().toLowerCase() === 'chromatic orb' && ability.level === 1 &&
      ability.source !== 'custom' && ability.executionProfile !== 'manual' && roll.dice?.replace(/\s/g,'') === '3d8';
    const customLeapRule = roll.diceRules?.matchingDice?.action === 'leap' ? roll.diceRules.matchingDice : undefined;
    if ((orbSpell || customLeapRule) && dice) {
      const mapId = getSessionById(sessionId)?.activeMapId;
      const casterToken = mapId ? listTokens(mapId).find(t => t.kind === kind && t.refId === entity.id) : undefined;
      const origin = casterToken ?? (targetTokenId ? getToken(targetTokenId) : null);
      if (!origin) return false;
      const slotLvl = Math.max(1, Math.min(9, castLevel ?? ability.level ?? 1));
      const maxLeaps = customLeapRule?.maxLeaps !== undefined && customLeapRule.maxLeaps !== 'slotLevel'
        ? Math.max(1, Math.floor(Number(customLeapRule.maxLeaps) || 1))
        : slotLvl;
      const leapRangeFt = customLeapRule?.leapRangeFt ? Math.max(5, Math.floor(customLeapRule.leapRangeFt)) : undefined;
      const orb: OrbChain = {
        slotLevel: slotLvl, leapsUsed: 0, visited: [], matches: [], available: true,
        ...(ability.name ? { spellName: ability.name } : {}),
        ...(maxLeaps !== slotLvl ? { maxLeaps } : {}),
        ...(leapRangeFt ? { leapRangeFt } : {}),
        ...(roll.diceRules ? { diceRules: roll.diceRules } : {}),
        origin: { mapId: origin.mapId, x: origin.x, y: origin.y, widthFt: origin.widthFt, miniatureWidthFt: origin.miniatureWidthFt },
      };
      if (targetTokenId) return resolveTargetedSpellAttack({sessionId,roller,title,description:ability.description,
        attackBonus:bonus,attackBonusDetail:bonusDetail,toHitSteps,dice,damageType:roll.damageType,targetTokenId,
        advantage,attacker:{kind,refId:entity.id},orb,diceRules:roll.diceRules,castingMod:spellcastingMod(stats, castingAbility),proficiency:prof,autoResolveDamage:rollOpts?.autoResolveDamage});
      addRollLog(sessionId,{roller,label:ability.name,expr:title,total:0,detail:`Choose the first target for ${ability.name}.`,
        apply:{amount:0,dc:0,dice,damageType:roll.damageType,attack:{attacker:{kind,refId:entity.id},bonus,bonusDetail,toHitSteps,advantage},
          ...(kind === 'pc' ? {owner:entity.id}:{}),orb:{...orb,initial:true}}});
      return true;
    }
    const attacks = spellInstanceCount(roll, castLevel, casterLevel);
    if (attacks > 0 && dice && targetTokenIds?.length) {
      if (targetTokenIds.length > attacks) return false;
      const rayPlans = targetTokenIds.map((tid, rayIndex) => {
        const tt = spellTarget(sessionId, tid);
        const t = tt && resolve(tt);
        if (!tt || !t) return null;
        const attackerToken = listTokens(tt.mapId).find(tok => tok.kind === kind && tok.refId === entity.id);
        if (attackerToken && !hasLineOfSight(attackerToken, tt, getMap(tt.mapId)?.walls)) return null;
        const attacker = kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id);
        const defender = tt.kind === 'pc' ? getCharacter(tt.refId) : getMonster(tt.refId);
        const within5 = !!attackerToken && tokensWithin5ft(attackerToken, tt, getMap(tt.mapId));
        const spellDistance = attackerToken ? tokenDistanceFt(attackerToken, tt, getMap(tt.mapId)) : Infinity;
        const rawAttackerConds = attacker?.conditions ?? [];
        const attackerConds = rayIndex > 0
          ? rawAttackerConds.filter(c => !c.combatEffect?.nextAttackDisadvantage)
          : rawAttackerConds;
        const spellEval = evaluateAttackContext({
          attackerConditions: attackerConds,
          targetConditions: defender?.conditions ?? [],
          attackerEntity: attacker ?? undefined,
          targetEntity: defender ?? undefined,
          within5ft: within5,
          distanceFt: spellDistance,
          manual: advantage,
          includeAttackerStances: false,
        });
        const attackDisList = rayIndex > 0
          ? spellAttackDis(kind, entity.id).filter(s => !/vicious mockery/i.test(s))
          : spellAttackDis(kind, entity.id);
        const adv = spellEval.adv ?? attackAdvantage(
          attacker ? combatLabels(attackerConds).filter(v => v.toLowerCase() !== 'invisible' || !defender || !seesInvisible(defender, spellDistance)) : [],
          t.conditionLabels.filter(v => v.toLowerCase() !== 'invisible' || !attacker || !seesInvisible(attacker, spellDistance)),
          within5,
          advantage,
          targetGivesAdvantage(t.kind, t.refId),
          attackDisList,
        );
        const autoCrit = autoCritFromConditions(t.conditionLabels, within5);
        const condRoll = attacker ? rollBlessBaneBonus(attacker) : { bonus: 0, notes: [] };
        return { rayIndex, tid, tt, t, attackerToken, adv, autoCrit, condRoll };
      });
      if (rayPlans.some(p => !p)) return false;
      const validPlans = rayPlans as NonNullable<(typeof rayPlans)[number]>[];
      if (validPlans[0]?.attackerToken) {
        faceTokenToward(sessionId, validPlans[0].attackerToken.id, validPlans[0].tt.id);
      }
      const d20Terms: { expr: string }[] = [];
      const saveDice: import('../../shared/dice.js').SaveDieInfo[] = [];
      for (const plan of validPlans) {
        const count = plan.adv.state ? 2 : 1;
        for (let k = 0; k < count; k++) {
          d20Terms.push({ expr: '1d20' });
          saveDice.push({
            rollKind: 'attack',
            target: { kind: plan.tt.kind, refId: plan.tt.refId, tokenId: plan.tt.id },
            modifier: bonus + plan.condRoll.bonus,
            dc: plan.t.ac,
            group: String(plan.rayIndex),
            mode: plan.adv.state,
            crit: !!plan.autoCrit,
          });
        }
      }
      const d20Rolls = withDiceMetadata({ label: `${title} — Spell Attack Rolls`, saveDice }, () => rollDicePool(d20Terms));
      breakInvisibility(kind, entity.id, 'making an attack roll');
      consumeAttackerNextAttackEffects(kind, entity.id);
      let termOffset = 0;
      const rayResults: {
        plan: (typeof validPlans)[number];
        face: number;
        d20detail: string;
        attackTotal: number;
        hit: boolean;
        crit: boolean;
        mirrorBlocked?: boolean;
      }[] = [];
      for (const plan of validPlans) {
        const f1 = d20Rolls[termOffset++]?.total ?? 10;
        const f2 = plan.adv.state ? (d20Rolls[termOffset++]?.total ?? f1) : f1;
        const face = plan.adv.state === 'dis' ? Math.min(f1, f2) : plan.adv.state === 'adv' ? Math.max(f1, f2) : f1;
        const d20detail = plan.adv.state ? `2d20(${plan.adv.state})[${f1}, ${f2} → ${face}]` : `d20[${face}]`;
        const fumble = face === 1;
        const attackTotal = face + bonus + plan.condRoll.bonus;
        let hit = face === 20 || (!fumble && attackTotal >= plan.t.ac);
        const crit = hit && (face === 20 || !!plan.autoCrit);
        let mirrorBlocked = false;
        if (hit && plan.attackerToken && mirrorIntercept(sessionId, plan.attackerToken, plan.tt, roller)) {
          hit = false;
          mirrorBlocked = true;
        }
        if (hit || mirrorBlocked) consumeHitAdvantage(plan.tt);
        rayResults.push({ plan, face, d20detail, attackTotal, hit, crit, mirrorBlocked });
      }
      const hitRays = rayResults.filter(r => r.hit);
      const attackRollId = newId();
      const summaryParts = rayResults.map((r, i) => {
        const condTxt = r.plan.condRoll.notes.length ? ` ${r.plan.condRoll.notes.join(' ')}` : '';
        return `Ray ${i + 1} → ${r.plan.t.name}: ${r.d20detail} ${bonusDetail}${condTxt} = ${r.attackTotal} vs AC ${r.plan.t.ac} — ${
          r.mirrorBlocked ? 'Mirror Image destroyed' : r.crit ? 'CRIT' : r.hit ? 'HIT' : 'MISS'
        }`;
      });
      const hitTargetCounts = new Map<string, { name: string; count: number }>();
      for (const hr of hitRays) {
        const key = hr.plan.tt.id;
        const prev = hitTargetCounts.get(key);
        if (prev) prev.count += 1;
        else hitTargetCounts.set(key, { name: hr.plan.t.name, count: 1 });
      }
      const hitTargetLabel = [...hitTargetCounts.values()]
        .map(v => v.count > 1 ? `${v.name} ×${v.count}` : v.name)
        .join(', ');
      addRollLog(sessionId, {
        roller,
        label: 'Attack',
        expr: title,
        total: rayResults[0]?.attackTotal ?? 0,
        detail: `${title}: ${summaryParts.join(' · ')}${hitRays.length ? ` — ${hitRays.length}/${rayResults.length} hit — roll damage` : ' — all rays missed'}`,
        description: ability.description || undefined,
        hideMods: hidesMods(kind, entity.id),
        reveal: {
          presentedLive: usingPhysicalDice(),
          kind: 'attack',
          title: `${title} — Spell Attack Rolls`,
          attacker: roller,
          target: hitTargetLabel || rayResults[0]?.plan.t.name,
          d20: rayResults[0]?.face ?? 10,
          toHit: [
            ...(toHitSteps.length ? toHitSteps : bonus ? [{ label: 'spell', value: bonus }] : []),
            ...(rayResults[0]?.plan.condRoll.bonus ? [{ label: rayResults[0].plan.condRoll.notes.join(' + ') || 'Bless/Bane', value: rayResults[0].plan.condRoll.bonus }] : []),
          ],
          attackTotal: rayResults[0]?.attackTotal ?? 0,
          outcome: hitRays.some(r => r.crit) ? 'crit' : hitRays.length ? 'hit' : 'miss',
        },
        ...(hitRays.length ? {
          pending: {
            rayHits: hitRays.map(hr => ({
              tokenId: hr.plan.tt.id,
              target: { kind: hr.plan.t.kind, refId: hr.plan.t.refId, name: hr.plan.t.name },
              crit: hr.crit,
              rayIndex: hr.plan.rayIndex,
            })),
            rayDice: dice,
            rayDamageBonus: damageBonus,
            rayCastLevel: castLevel,
            target: {
              kind: hitRays[0].plan.t.kind,
              refId: hitRays[0].plan.t.refId,
              name: hitTargetLabel,
            },
            attacker: { kind, refId: entity.id },
            weapon: title,
            amount: 0,
            damageType: roll.damageType,
            crit: hitRays.some(hr => hr.crit),
            dice: [{ label: `${hitRays.length}× ${dice}`, value: 0, faces: [] }],
            mods: damageBonus?.value ? [damageBonus] : [],
            ...(customEffectActive && customEffectMeta ? { customEffect: roll.customEffect, customEffectMeta } : {}),
            ...(kind === 'pc' ? { owner: entity.id } : {}),
          },
        } : {}),
      }, attackRollId);
      return true;
    }
    if (attacks > 0 && dice) {
      addRollLog(sessionId, {
        roller, label: ability.name, expr: title, total: 0,
        detail: `${title}: ${attacks} separate spell attacks — assign one ray per target click; each hit rolls ${dice}${dmgType} damage`,
        description: ability.description || undefined,
        apply: {
          amount: 0, dc: 0, attacks, dice: effectiveDmgDice || undefined, damageType: roll.damageType, damageBonus,
          attack: {
            attacker: { kind, refId: entity.id }, bonus, bonusDetail, toHitSteps, advantage,
            ...(customEffectActive && customEffectMeta ? { customEffect: roll.customEffect, customEffectMeta } : {}),
          },
          ...(kind === 'pc' ? { owner: entity.id } : {}),
        },
      });
      return true;
    }
    // Targeted: roll vs the token's AC and auto-apply typed damage like a weapon.
    const meleeSpell = roll.attackRange === 'melee'
      ? true
      : roll.attackRange === 'ranged'
        ? false
        : /\bmelee\s+spell\s+attack\b/i.test(ability.description ?? '') ||
          /·\s*touch\b/i.test(ability.meta ?? '') ||
          ['shocking grasp', 'chill touch', 'vampiric touch', 'flame blade', 'spiritual weapon', "mordenkainen's sword"].includes(rawKey);
    if (
      targetTokenId &&
      resolveTargetedSpellAttack({
        linked:linkedContext,
        originTokenId:reuse&&spellKey(ability.name)==='spiritual weapon'?(kind==='pc'?getCharacter(entity.id):getMonster(entity.id))?.conditions.find(c=>c.id===reuse)?.combatEffect?.summonTokenId:undefined,
        sessionId,
        roller,
        title,
        description: ability.description || undefined,
        attackBonus: bonus,
        attackBonusDetail: bonusDetail,
        toHitSteps,
        dice: effectiveDmgDice || undefined,
        damageType: roll.damageType,
        damageBonus,
        targetTokenId,
        advantage,
        attacker: { kind, refId: entity.id },
        isMeleeSpell: meleeSpell,
        diceRules: roll.diceRules,
        autoResolveDamage: rollOpts?.autoResolveDamage,
        castingMod: spellcastingMod(stats, castingAbility),
        proficiency: prof,
        ...(customEffectActive && customEffectMeta ? { onHitCustomEffect: { ...customEffectMeta, customEffect: roll.customEffect! } } : {}),
      })
    )
      return true;
    // Untargeted fallback: to-hit + damage are logged but not applied.
    const { face, detail: d20detail } = rollD20Detail(advantage, { halflingLucky: hasHalflingLucky(entity) });
    const untargetedAttacker = kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id);
    const untargetedCond = untargetedAttacker ? rollBlessBaneBonus(untargetedAttacker, 'attack') : { bonus: 0, notes: [] };
    consumeAttackerNextAttackEffects(kind, entity.id);
    const attackTotal = face + bonus + untargetedCond.bonus;
    const crit = face === 20;
    let dmgVal = 0;
    let dmgFaces = '';
    if (effectiveDmgDice) {
      const [first,second]=rollDicePool([{expr:effectiveDmgDice},...(crit?[{expr:criticalDiceExpression(effectiveDmgDice),critical:true}]:[])]);
      dmgVal=first?.total??0;
      dmgFaces=first?.detail.replace(/ = -?\d+$/, '')??effectiveDmgDice;
      if(second){dmgVal+=second.total;dmgFaces+=` + ${second.detail.replace(/ = -?\d+$/, '')} crit`;}
      if(damageBonus?.value){dmgVal+=damageBonus.value;dmgFaces+=` ${signed(damageBonus.value)}[${damageBonus.label}]`;}

    }
    addRollLog(sessionId, {
      roller,
      label: 'Attack',
      expr: title,
      total: attackTotal,
      detail:
        `${title}: ${d20detail} ${bonusDetail}${untargetedCond.notes.length ? ` ${untargetedCond.notes.join(' ')}` : ''} = ${attackTotal} to hit` +
        (effectiveDmgDice ? `, ${dmgVal}${dmgType} dmg [${dmgFaces}]` : '') +
        (crit ? ' — CRIT' : ''),
      description: ability.description || undefined,
    });
    return true;
  }

  if (roll.kind === 'heal') {
    // Healing SPELLS add the caster's spellcasting mod (Cure Wounds & co.);
    // plain abilities use their dice as written (bake any flat into the dice).
    const healDice = effectiveDmgDice;
    const bonusKind = roll.healingBonus ?? (ability.type === 'spell' ? 'spellcasting' : 'none');
    const castMod = !healDice && customEffectActive && roll.healingBonus === undefined
      ? 0
      : bonusKind === 'spellcasting' ? spellcastingMod(stats, castingAbility)
      : bonusKind === 'fighterLevel' ? classLevelFor({ ...entity, className: entity.className ?? '' }, 'fighter') : 0;
    const useRuledHeal = !!(healDice && hasActiveDiceRules(roll.diceRules));
    const ruledHeal = useRuledHeal
      ? rollRuledDamagePool({
          title: ability.name,
          diceExpr: healDice,
          crit: false,
          damageType: 'healing',
          diceRules: roll.diceRules,
          castingMod: spellcastingMod(stats, castingAbility),
          proficiency: prof,
          fastPathLabel: `${ability.name} — Healing Roll`,
        })
      : null;
    const healRoll = healDice && !useRuledHeal
      ? withDiceMetadata({label:`${ability.name} — Healing Roll`},()=>rollDice(healDice))
      : null;
    const healDiceTotal = ruledHeal ? ruledHeal.total : (healRoll?.total ?? 0);
    const healDiceFaces = ruledHeal ? ruledHeal.keptFaces : (healRoll?.rolls ?? []);
    const hasHealDiceResult = !!(ruledHeal || healRoll);
    const bonusLabel=bonusKind==='fighterLevel'?'Fighter level':`${castingAbility??'Spellcasting'} modifier`;
    const healingId=newId();
    const val = Math.max(0, healDiceTotal + castMod);
    const maxT = spellMaxTargets(roll, castLevel, ability.level) ?? 6;
    const temporary = roll.healingMode === 'temporary';
    const multiple = !temporary && roll.targetMode === 'multiple';
    const healFacesText = ruledHeal ? ruledHeal.parts.join('') : (healRoll ? healRoll.rolls.join(' + ') : healDice);
    const buildHealReveal = (targetName: string | undefined, opts: { healing?: number; temporaryHp?: number }): RollReveal | undefined => {
      if (!hasHealDiceResult) return undefined;
      const baseReveal = healRoll
        ? diceReveal(roller, healRoll, `${ability.name} — ${temporary ? 'Temporary HP' : 'Healing'}`)
        : {
            kind: 'damage' as const,
            title: `${ability.name} — ${temporary ? 'Temporary HP' : 'Healing'}`,
            attacker: roller,
            outcome: 'hit' as const,
            damageDice: ruledHeal!.steps,
          };
      return {
        ...baseReveal,
        target: targetName,
        damage: val,
        ...opts,
        damageMods: [
          ...(baseReveal.damageMods ?? []),
          ...(castMod ? [{ label: bonusLabel, value: castMod }] : []),
          ...(val !== healDiceTotal + castMod ? [{ label: 'Minimum healing', value: val - healDiceTotal - castMod }] : []),
        ],
      };
    };
    if (multiple && targetTokenIds?.length) {
      if (targetTokenIds.length > maxT) return false;
      const seen = new Set<string>();
      const healedParts: string[] = [];
      let lastNote: RollEntry['hpNote'];
      for (const tid of targetTokenIds) {
        const tTok = spellTarget(sessionId, tid);
        const res = tTok && resolve(tTok);
        const rec = tTok && (tTok.kind === 'pc' ? getCharacter(tTok.refId) : getMonster(tTok.refId));
        if (!tTok || !res || !rec || (tTok.kind === 'monster' && (rec as Monster).objectKind)) return false;
        const entKey = `${tTok.kind}:${tTok.refId}`;
        if (seen.has(entKey)) return false;
        seen.add(entKey);
      }
      for (const tid of targetTokenIds) {
        const tTok = getToken(tid)!;
        const res = resolve(tTok)!;
        const rec = (tTok.kind === 'pc' ? getCharacter(tTok.refId) : getMonster(tTok.refId))!;
        const dead = isDeadEntity(tTok.kind, rec);
        const blocked = rec.conditions.some(c => c.combatEffect?.preventsHealing);
        if (dead) {
          healedParts.push(`${res.name} (dead — no effect)`);
        } else {
          const fxNotes: string[] = [];
          if (blocked) {
            fxNotes.push('prevented');
          } else {
            if (val > 0) {
              lastNote = applyDamageNoted(tTok.kind, tTok.refId, -val, undefined, undefined, false, healingId, ability.name) ?? lastNote;
            }
            if (val > 0 || !customEffectActive) fxNotes.push(`+${val} HP`);
          }
          if (customEffectActive && customEffectMeta) {
            const ceRes = applyCustomSpellEffectToEntity({
              sessionId,
              casterKind: kind,
              casterId: entity.id,
              spellName: customEffectMeta.spellName,
              castLevel: customEffectMeta.castLevel,
              castId: customEffectMeta.castId,
              concentration: customEffectMeta.concentration,
              dc: customEffectMeta.dc,
              targetKind: tTok.kind,
              targetRefId: tTok.refId,
              customEffect: roll.customEffect!,
              visualRollId: healingId,
            });
            if (ceRes.appliedLabel) fxNotes.push(ceRes.appliedLabel);
            if (ceRes.curedLabels.length) fxNotes.push(`cured ${ceRes.curedLabels.join(', ')}`);
          }
          healedParts.push(`${res.name} ${fxNotes.join(', ')}`);
        }
      }
      addRollLog(sessionId, {
        roller,
        label: ability.name,
        expr: title,
        total: val,
        detail: `${title}: ${hasHealDiceResult || castMod ? `${val} healing [${healFacesText}${
          castMod ? ` ${castMod > 0 ? '+' : '-'} ${Math.abs(castMod)} ${bonusLabel}` : ''
        }] ` : ''}→ ${healedParts.join(', ')}`,
        description: ability.description || undefined,
        hpNote: lastNote,
        reveal: buildHealReveal(healedParts.map(p => p.split(' ')[0]).join(', '), { healing: val }),
      }, healingId);
      return true;
    }
    // Targeted (floating menu / the heal-target dropdown): apply it right away.
    const tok = targetTokenId ? getToken(targetTokenId) : null;
    const target = multiple ? null : (roll.healTarget === 'self' || roll.customEffect?.target === 'self')
      ? { kind, refId: entity.id, name: kind === 'pc' ? getCharacter(entity.id)!.name : getMonster(entity.id)!.name }
      : tok ? resolve(tok) : null;
    // Dead creatures can't regain hit points — the heal is spent, but lands on
    // nothing, and the log says so rather than claiming +HP.
    const targetEntity = target
      ? target.kind === 'pc' ? getCharacter(target.refId) : getMonster(target.refId)
      : null;
    const targetDead = !!(target && targetEntity && isDeadEntity(target.kind, targetEntity));
    const healingBlocked=!!targetEntity?.conditions.some(c=>c.combatEffect?.preventsHealing);
    const healNote =
      target && val > 0 && !targetDead && !healingBlocked && !temporary
        ? applyDamageNoted(target.kind, target.refId, -val, undefined, undefined, false, healingId, ability.name)
        : undefined;
    const curedLabels: string[] = [];
    if (isCanonicalHeal && target && !targetDead && !temporary) {
      const liveTarget = target.kind === 'pc' ? getCharacter(target.refId) : getMonster(target.refId);
      for (const c of liveTarget?.conditions ?? []) {
        if (!c.isConcentration && ['blinded', 'deafened', 'poisoned'].includes(c.label.trim().toLowerCase())) {
          curedLabels.push(c.label);
          clearCondition(target.kind, target.refId, c.id);
        }
      }
    }
    let appliedFxLabel: string | undefined;
    if (customEffectActive && customEffectMeta && target && !targetDead) {
      const dest = roll.customEffect!.target === 'self' ? { kind, refId: entity.id } : { kind: target.kind, refId: target.refId };
      const ceRes = applyCustomSpellEffectToEntity({
        sessionId,
        casterKind: kind,
        casterId: entity.id,
        spellName: customEffectMeta.spellName,
        castLevel: customEffectMeta.castLevel,
        castId: customEffectMeta.castId,
        concentration: customEffectMeta.concentration,
        dc: customEffectMeta.dc,
        targetKind: dest.kind,
        targetRefId: dest.refId,
        customEffect: roll.customEffect!,
        visualRollId: healingId,
      });
      for (const l of ceRes.curedLabels) {
        if (!curedLabels.includes(l)) curedLabels.push(l);
      }
      appliedFxLabel = ceRes.appliedLabel;
    }
    const temporaryTotal = temporary && targetEntity ? Math.max(targetEntity.tempHp, val) : undefined;
    if (temporary && target && temporaryTotal !== undefined) {
      setTempHp(target.kind, target.refId, temporaryTotal);
      if (isAgathys && val > 0) {
        const cur = target.kind === 'pc' ? getCharacter(target.refId) : getMonster(target.refId);
        for (const c of cur?.conditions ?? []) {
          if (c.combatEffect?.spell === 'Armor of Agathys') clearCondition(target.kind, target.refId, c.id);
        }
        setCondition(target.kind, target.refId, {
          id: newId(),
          label: `Armor of Agathys (${val} cold)`,
          aura: 'blue',
          isConcentration: false,
          customText: `Deals ${val} Cold damage to creatures that hit you with a melee attack while these temporary HP remain.`,
          combatEffect: {
            casterKind: kind,
            casterId: entity.id,
            spell: 'Armor of Agathys',
            castLevel: castLevel ?? 1,
            expiresAt: Date.now() + 3600_000,
          },
        });
        queueSpellImpact(sessionId, target.kind, target.refId, 'Armor of Agathys', healingId);
      }
    }
    const fxNote = `${curedLabels.length ? ` · cured ${curedLabels.join(', ')}` : ''}${appliedFxLabel ? ` · ${appliedFxLabel}` : ''}`;
    addRollLog(sessionId, {
      roller,
      label: ability.name,
      expr: title,
      total: val,
      detail:
        `${title}: ${hasHealDiceResult || castMod ? `${val} ${temporary ? 'temporary HP' : 'healing'} [${healFacesText}${
          castMod ? ` ${castMod > 0 ? '+' : '-'} ${Math.abs(castMod)} ${bonusLabel}` : ''
        }]` : 'effect'}` +
        (target
          ? temporary
            ? ` → ${target.name}: ${temporaryTotal} temporary HP (keeps the larger pool)${fxNote}`
            : targetDead
            ? ` → ${target.name} is dead; healing has no effect`
            : healingBlocked ? ` → ${target.name}: Chill Touch prevents healing${fxNote}` : ` → ${target.name}${val > 0 || !customEffectActive ? ` +${val} HP` : ''}${fxNote}`
          : multiple ? ` — apply this roll to up to ${maxT} chosen creatures` : ''),
      description: ability.description || undefined,
      hpNote: healNote,
      apply: multiple ? { amount: val, dc: 0, healing: true, targetMode: 'multiple',
        maxTargets: maxT, owner: kind === 'pc' ? entity.id : undefined, consumedTargets: [],
        ...(customEffectActive && customEffectMeta ? {
          caster: { kind, refId: entity.id },
          customEffect: roll.customEffect,
          customEffectMeta: {
            spellName: customEffectMeta.spellName,
            castLevel: customEffectMeta.castLevel,
            castId: customEffectMeta.castId,
            concentration: customEffectMeta.concentration,
          },
        } : {}) } : undefined,
      reveal: buildHealReveal(target?.name, {
        healing: target && !temporary ? (targetDead || healingBlocked ? 0 : val) : undefined,
        temporaryHp: temporary && targetEntity ? Math.max(0, (temporaryTotal ?? 0) - targetEntity.tempHp) : undefined,
      }),
    }, healingId);
    return true;
  }

  // A split spell (e.g. Magic Missile): assign one dart per target, each dart's
  // dice rolled ON the click (not pre-rolled). Upcasting adds darts, not dice.
  // `owner` lets the CASTER (the player) assign the darts, not only the DM.
  const instanceCount = spellInstanceCount(roll, castLevel, casterLevel);
  if (roll.kind === 'damage' && instanceCount > 0 && dice && targetTokenIds?.length) {
    if (targetTokenIds.length > instanceCount) return false;
    const dartPlans = targetTokenIds.map((tid, dartIdx) => {
      const tok = spellTarget(sessionId, tid);
      const r = tok && resolve(tok);
      if (!tok || !r) return null;
      const source = listTokens(tok.mapId).find(t => t.kind === kind && t.refId === entity.id);
      if (source && !hasLineOfSight(source, tok, getMap(tok.mapId)?.walls)) return null;
      return { dartIdx, tok, r, source };
    });
    if (dartPlans.some(p => !p)) return false;
    const validDarts = dartPlans as NonNullable<(typeof dartPlans)[number]>[];
    if (validDarts[0]?.source) {
      faceTokenToward(sessionId, validDarts[0].source.id, validDarts[0].tok.id);
    }
    const flatFromExpr = flatBonusInExpr(dice);
    const dicePerDart = countDiceInExpr(dice);
    const terms = validDarts.map(() => ({ expr: dice }));
    const saveDice: import('../../shared/dice.js').SaveDieInfo[] = [];
    for (const plan of validDarts) {
      for (let k = 0; k < dicePerDart; k++) {
        saveDice.push({
          rollKind: 'damage',
          target: { kind: plan.tok.kind, refId: plan.tok.refId, tokenId: plan.tok.id },
          modifier: flatFromExpr + (damageBonus?.value ?? 0),
          dc: 0,
          group: String(plan.dartIdx),
          damageType: roll.damageType,
        });
      }
    }
    const rolledDarts = withDiceMetadata({ label: `${title} — Spell Damage`, saveDice }, () => rollDicePool(terms));
    const castRollId = newId();
    const missile = ability.name.trim().toLowerCase() === 'magic missile';
    let totalApplied = 0;
    const detailParts: string[] = [];
    const revealDice: NonNullable<RollReveal['damageDice']> = [];
    const revealMods: NonNullable<RollReveal['damageMods']> = [];
    let lastHpNote: RollEntry['hpNote'];
    const pendingShieldByTarget = new Map<string, {
      tok: Token;
      r: Resolved;
      shield: NonNullable<import('../../shared/types.js').PendingDamage['shield']>;
      amount: number;
      base: number;
      faces: number[];
      firstDartIdx: number;
      dartCount: number;
    }>();
    for (let i = 0; i < validDarts.length; i++) {
      const { dartIdx, tok, r } = validDarts[i];
      const rolled = rolledDarts[i];
      const base = (rolled?.total ?? 0) + (damageBonus?.value ?? 0);
      const dartFaces = rolled?.rolls ?? [];
      const mult = damageMultiplier(roll.damageType, r.resistances, r.weaknesses, r.immunities, { magical: true });
      const targetEnt = tok.kind === 'pc' ? getCharacter(tok.refId) : getMonster(tok.refId);
      const shielded = missile && targetEnt && shieldAcBonus(targetEnt) > 0;
      const dmg = shielded ? 0 : Math.max(0, Math.floor(base * mult));
      const targetKey = `${tok.kind}:${tok.refId}`;
      const existingShield = pendingShieldByTarget.get(targetKey);
      const shield = existingShield?.shield ?? (!shielded && missile ? shieldGate(sessionId, tok.kind, tok.refId) : undefined);
      if (shield) {
        if (existingShield) {
          existingShield.amount += dmg;
          existingShield.base += base;
          existingShield.faces.push(...dartFaces);
          existingShield.dartCount += 1;
        } else {
          pendingShieldByTarget.set(targetKey, {
            tok,
            r,
            shield,
            amount: dmg,
            base,
            faces: [...dartFaces],
            firstDartIdx: dartIdx,
            dartCount: 1,
          });
        }
        detailParts.push(`Dart ${dartIdx + 1} → ${r.name}: ${dmg}${dmgType} (awaiting Shield)`);
        continue;
      }
      totalApplied += dmg;
      if (dmg > 0) {
        lastHpNote = applyDamageNoted(
          r.kind,
          r.refId,
          dmg,
          roll.damageType,
          { kind, refId: entity.id },
          false,
          castRollId,
          spellImpactName(title) ?? spellImpactName(ability.name),
          undefined,
          { id: castRollId, order: dartIdx },
        ) ?? lastHpNote;
        noteConcentration(sessionId, r.kind, r.refId, dmg);
      }
      revealDice.push({ label: `Dart ${dartIdx + 1} (${r.name})`, value: dmg, faces: dartFaces, diceExpression: dice });
      detailParts.push(
        shielded
          ? `Dart ${dartIdx + 1} → ${r.name}: blocked by Shield`
          : `Dart ${dartIdx + 1} → ${r.name}: ${dmg}${dmgType} [${dartFaces.join(',')}${flatFromExpr ? `${flatFromExpr >= 0 ? '+' : ''}${flatFromExpr}` : ''}]`,
      );
    }
    for (const ps of pendingShieldByTarget.values()) {
      const dartDice = [{ label: `${ps.dartCount}× ${dice}`, value: ps.base, faces: ps.faces }];
      addRollLog(sessionId, {
        roller,
        label: 'Damage',
        total: ps.amount,
        expr: ps.dartCount > 1 ? `${ps.dartCount} darts` : `dart ${ps.firstDartIdx + 1}`,
        detail: `${ps.r.name}: Magic Missile targets you — choose Shield or pass.`,
        pending: {
          impact: { id: castRollId, order: ps.firstDartIdx },
          shield: { ...ps.shield, automatic: true },
          target: { kind: ps.tok.kind, refId: ps.tok.refId, name: ps.r.name },
          attacker: { kind, refId: entity.id },
          weapon: 'Magic Missile',
          amount: ps.amount,
          crit: false,
          dice: dartDice,
          mods: ps.amount !== ps.base ? [{ label: 'Damage adjustment', value: ps.amount - ps.base }] : [],
          damageType: roll.damageType,
          owner: kind === 'pc' ? entity.id : undefined,
        },
      });
    }
    const targetCounts = new Map<string, { name: string; count: number }>();
    for (const d of validDarts) {
      const prev = targetCounts.get(d.tok.id);
      if (prev) prev.count += 1;
      else targetCounts.set(d.tok.id, { name: d.r.name, count: 1 });
    }
    const targetSummary = [...targetCounts.values()].map(v => v.count > 1 ? `${v.name} ×${v.count}` : v.name).join(', ');
    addRollLog(sessionId, {
      roller,
      label: ability.name,
      expr: title,
      total: totalApplied,
      detail: `${title}: ${detailParts.join(' · ')} (total ${totalApplied}${dmgType} damage)`,
      description: ability.description || undefined,
      hpNote: lastHpNote,
      reveal: {
        presentedLive: usingPhysicalDice(),
        kind: 'damage',
        title: `${title} — Spell Damage`,
        attacker: roller,
        target: targetSummary,
        outcome: 'hit',
        damageDice: revealDice,
        ...(revealMods.length ? { damageMods: revealMods } : {}),
        damage: totalApplied,
        damageType: roll.damageType,
      },
      hideMods: hidesMods(kind, entity.id),
    }, castRollId);
    return true;
  }
  if (roll.kind === 'damage' && instanceCount > 0 && dice) {
    addRollLog(sessionId, {
      roller,
      label: ability.name,
      expr: title,
      total: 0,
      detail: `${title}: ${instanceCount} × [${dice}]${dmgType} — assign one dart per target (rolls on each hit)`,
      description: ability.description || undefined,
      apply: {
        amount: 0,
        dc,
        damageType: roll.damageType,
        darts: instanceCount,
        caster:{kind,refId:entity.id},
        dice,
        owner: kind === 'pc' ? entity.id : undefined,
      },
    });
    return true;
  }

  // Saveless no-dice custom buff / cure cast directly on self or single untargeted ally.
  const casterDisplayName = (kind === 'pc' ? getCharacter(entity.id) : getMonster(entity.id))?.name ?? roller;
  if (
    roll.kind === 'damage' &&
    !effectiveDmgDice &&
    customEffectActive &&
    customEffectMeta &&
    (roll.customEffect!.target === 'self' ||
      ((roll.customEffect!.target === 'ally' || !roll.customEffect!.target) &&
        !targetTokenId &&
        !targetTokenIds?.length &&
        !isMultiTargetSpell(ability, castLevel)))
  ) {
    const dest = roll.customEffect!.target === 'self' || !targetTokenId
      ? { kind, refId: entity.id, name: casterDisplayName }
      : (() => {
          const tok = getToken(targetTokenId);
          const res = tok && resolve(tok);
          return tok && res ? { kind: tok.kind, refId: tok.refId, name: res.name } : { kind, refId: entity.id, name: casterDisplayName };
        })();
    const customRollId = newId();
    const ceRes = applyCustomSpellEffectToEntity({
      sessionId,
      casterKind: kind,
      casterId: entity.id,
      spellName: customEffectMeta.spellName,
      castLevel: customEffectMeta.castLevel,
      castId: customEffectMeta.castId,
      concentration: customEffectMeta.concentration,
      dc: customEffectMeta.dc,
      targetKind: dest.kind,
      targetRefId: dest.refId,
      customEffect: roll.customEffect!,
      visualRollId: customRollId,
    });
    const parts: string[] = [];
    if (ceRes.appliedLabel) parts.push(ceRes.appliedLabel);
    if (ceRes.curedLabels.length) parts.push(`cured ${ceRes.curedLabels.join(', ')}`);
    const customSummary = formatCustomEffectSummary(roll.customEffect);
    if (!parts.length && customSummary) parts.push(customSummary);
    addRollLog(sessionId, {
      roller,
      label: ability.name,
      expr: title,
      total: 0,
      detail: `${title} → ${dest.name}: ${parts.length ? parts.join(' · ') : 'applied'}${customEffectMeta.concentration ? ' (concentrating)' : ''}`,
      description: ability.description || undefined,
      hideMods: hidesMods(kind, entity.id),
    }, customRollId);
    return true;
  }

  // 'save' and 'damage' both roll the (scaled) dice ONCE at cast; 'save' notes the
  // target DC. The single rolled total is the spell's damage — applying it to each
  // target later (resolveForcedSave) just halves/applies this number, so only the
  // CAST reveals an animation, not each application.
  const saveFirst=!!controlEffect&&spellKey(ability.name)==='phantasmal killer';
  const passiveSpell = detectSpellPassiveRules(entity, roll.damageType, roll);
  const useRuledSpellPool = !!(effectiveDmgDice && !saveFirst && hasActiveDiceRules(passiveSpell.mergedRules));
  const ruledSpell = useRuledSpellPool
    ? rollRuledDamagePool({
        title: ability.name,
        diceExpr: effectiveDmgDice,
        crit: false,
        damageType: roll.damageType,
        diceRules: passiveSpell.mergedRules,
        castingMod: spellcastingMod(stats, castingAbility),
        proficiency: prof,
        fastPathLabel: `${title} — Spell Damage`,
      })
    : null;
  const dmgRoll = effectiveDmgDice && !saveFirst && !useRuledSpellPool ? rollDice(effectiveDmgDice) : null;
  const bonusMatchDmg = ruledSpell?.matchingBonus?.total ?? 0;
  const diceVal = (ruledSpell ? ruledSpell.total + bonusMatchDmg : (dmgRoll?.total ?? 0));
  const val = Math.max(0, diceVal + (effectiveDmgDice && damageBonus?.value ? damageBonus.value : 0));
  const dmgFaces = ruledSpell
    ? ruledSpell.parts.join('') + (ruledSpell.matchingBonus ? ruledSpell.matchingBonus.parts.join('') : '')
    : (dmgRoll ? `${effectiveDmgDice}[${dmgRoll.rolls.join(',')}]` : effectiveDmgDice);
  const customDesc = customEffectActive ? formatCustomEffectSummary(roll.customEffect) : '';
  const note =
    roll.kind === 'save' && roll.save
      ? ` — DC ${dc} ${roll.save} save${effectiveDmgDice ? (roll.saveDamage === 'none' ? ' for no damage' : ' for half') : customDesc ? ` · ${customDesc}` : ' (effects resolved manually)'}`
      : roll.kind === 'damage'
        ? (effectiveDmgDice ? ' (auto-hit)' : customDesc ? ` · ${customDesc}` : '')
        : '';
  // Stamp the PC caster as `owner` so THEY (not just the DM) keep the apply payload
  // (visibility.ts) and get the "Apply damage" click-to-target button for their own
  // AOE spell — the dice are rolled once here, applied per target on each click.
  const apply = applyPayload(roll, val, dc);
  if (apply && passiveSpell.ignoresResistance && roll.damageType) {
    apply.ignoreResistanceType = roll.damageType;
  }
  const customMaxTargets = spellMaxTargets(roll, castLevel, ability.level);
  if (apply && customMaxTargets !== undefined) {
    apply.maxTargets = customMaxTargets;
    apply.targetMode = customMaxTargets > 1 ? 'multiple' : 'single';
  } else if (apply && !isMultiTargetSpell(ability, castLevel)) {
    apply.targetMode = 'single';
  }
  if (apply && kind === 'pc') apply.owner = entity.id;
  if (apply && customEffectActive && customEffectMeta) {
    apply.caster = { kind, refId: entity.id };
    apply.customEffect = roll.customEffect;
    apply.customEffectMeta = {
      spellName: customEffectMeta.spellName,
      castLevel: customEffectMeta.castLevel,
      castId: customEffectMeta.castId,
      concentration: customEffectMeta.concentration,
    };
  }
  if (apply && saveFirst) apply.saveFirstDamage=effectiveDmgDice;
  if (apply && controlEffect) {
    const controlKey = abilityKey(ability);
    if (isFaerieFire) {
      apply.maxTargets = undefined;
      apply.targetMode = 'multiple';
      apply.effect = { ...controlEffect, condition: 'Faerie Fire', durationRounds: 10, grantsAdvantageToAttackers: true, suppressesInvisibility: true };
    } else if (isEntangle) {
      apply.maxTargets = undefined;
      apply.targetMode = 'multiple';
      apply.effect = { ...controlEffect, condition: 'Restrained', durationRounds: 10 };
    } else if (isSlow) {
      apply.maxTargets = 6;
      apply.targetMode = 'multiple';
      apply.effect = { ...controlEffect, condition: 'Slow', durationRounds: 10, repeatSave: 'WIS' };
    } else if (isHideousLaughter) {
      apply.maxTargets = Math.max(1, (castLevel ?? 1) - 1 + 1);
      apply.targetMode = (apply.maxTargets ?? 1) > 1 ? 'multiple' : 'single';
      apply.effect = { ...controlEffect, condition: "Tasha's Hideous Laughter", durationRounds: 10, repeatSave: 'WIS' };
    } else {
      apply.maxTargets = controlKey==='hypnotic pattern'?undefined:controlKey==='phantasmal killer'?1:Math.max(1,(castLevel??ability.level??2)-(ability.level??2)+1);
      apply.targetMode = controlKey==='hypnotic pattern'||(apply.maxTargets??1)>1 ? 'multiple' : 'single';
      apply.effect = {...controlEffect,condition:controlKey==='hypnotic pattern'?'Hypnotic Pattern':controlKey==='phantasmal killer'?'Phantasmal Killer':'Paralyzed',eligibleCreatureType:controlKey==='hold person'?'humanoid':undefined,
        durationRounds:10,repeatSave:controlKey==='hypnotic pattern'?undefined:'WIS',...(controlKey==='phantasmal killer'?{repeatDamage:dice,damageType:'psychic',attackDisadvantage:true,checkDisadvantage:true}:{})};
    }
  } else if (apply && isBlindnessDeafness) {
    const chosenCond = choiceWord?.trim().toLowerCase() === 'deafened' ? 'Deafened' : 'Blinded';
    const round = getSessionById(sessionId)?.combatRound ?? 0;
    apply.maxTargets = Math.max(1, (castLevel ?? 2) - 2 + 1);
    apply.targetMode = apply.maxTargets > 1 ? 'multiple' : 'single';
    apply.effect = {
      casterKind: kind,
      casterId: entity.id,
      spell: ability.name,
      castLevel: castLevel ?? 2,
      castId: newId(),
      condition: chosenCond,
      durationRounds: 10,
      expiresAt: Date.now() + 10 * 6000,
      ...(round > 0 ? { expiresRound: round + 10 } : {}),
      repeatSave: 'CON',
    };
  } else if (apply && isViciousMockery) {
    apply.effect = {
      casterKind: kind,
      casterId: entity.id,
      spell: 'Vicious Mockery',
      castLevel: 0,
      castId: newId(),
      condition: 'Vicious Mockery (disadv next attack)',
      durationRounds: 2,
      expiresAt: Date.now() + 12000,
      nextAttackDisadvantage: true,
      once: true,
    };
  } else if (apply && isArmsOfHadar) {
    apply.effect = {
      casterKind: kind,
      casterId: entity.id,
      spell: 'Arms of Hadar',
      castLevel: castLevel ?? 1,
      castId: newId(),
      condition: 'Arms of Hadar (no reactions)',
      durationRounds: 2,
      expiresAt: Date.now() + 12000,
      noOpportunityAttacks: true,
      untilTargetStart: true,
    };
  }
  if (apply && isHarm) {
    apply.harmReduceMaxHp = true;
    apply.caster = { kind, refId: entity.id };
  }
  // A selected single target belongs on the damage result as well as the later
  // save. Area casts keep their target selection workflow and have no one target.
  const selectedToken = targetTokenId && !isMultiTargetSpell(ability, castLevel) ? getToken(targetTokenId) : null;
  if (targetTokenIds?.length && apply) {
    if (apply.maxTargets && targetTokenIds.length > apply.maxTargets) return false;
    const seen = new Set<string>();
    for (const tid of targetTokenIds) {
      const tok = spellTarget(sessionId, tid);
      if (!tok) return false;
      const entKey = `${tok.kind}:${tok.refId}`;
      if (seen.has(entKey)) return false;
      seen.add(entKey);
    }
  }
  const selectedTarget = selectedToken ? resolve(selectedToken) : null;
  const damageReveal:RollReveal|undefined = val > 0 && (dmgRoll || ruledSpell) ? {
    kind:'damage', title:`${title} — Damage Roll`, attacker:(kind==='pc'?getCharacter(entity.id):getMonster(entity.id))?.name??roller,
    target:selectedTarget?.name, outcome:'hit',
    damageDice: ruledSpell
      ? [...ruledSpell.steps, ...(ruledSpell.matchingBonus?.steps ?? [])]
      : [{label:dice,value:dmgRoll!.total,faces:dmgRoll!.rolls}],
    ...(damageBonus?.value ? {damageMods:[damageBonus]} : {}),
    damage:val, damageType:roll.damageType,
  } : undefined;
  // Finish the damage calculation in its original tray before a save replaces
  // it. The committed log must not queue that earlier tray a second time.
  const damagePresented = !!damageReveal && presentLiveCalculation(
    `ability-damage:${kind}:${entity.id}:${ability.id}:${targetTokenId??'area'}`, damageReveal,
  );
  const controlDetail = () => {
    if (party === 'hypnotic pattern') return 'Hypnotic Pattern: failed Wisdom saves cause Charmed, Incapacitated and speed 0. Damage, an action to shake awake, or ending the spell clears the effect.';
    if (isFaerieFire) return `${title}: creatures in the 20-ft cube make a DEX save or are outlined by Faerie Fire (attacks against them have advantage; cannot benefit from invisibility).`;
    if (isEntangle) return `${title}: creatures in the 20-ft square make a STR save or become Restrained while concentrating.`;
    if (isSlow) return `${title}: choose up to 6 creature(s); a failed WIS save applies Slow (-2 AC & DEX saves, halved speed, no reactions; repeat WIS save at end of turn).`;
    if (isHideousLaughter) return `${title}: choose up to ${apply!.maxTargets} creature(s); a failed WIS save applies Tasha's Hideous Laughter (Prone & Incapacitated; repeats at turn end and with Advantage when damaged).`;
    if (isBlindnessDeafness) return `${title}: choose up to ${apply!.maxTargets} creature(s); a failed CON save applies ${apply!.effect!.condition} (repeat CON save at end of turn).`;
    return `${title}: choose up to ${apply!.maxTargets} eligible creature(s); a failed WIS save applies ${apply!.effect!.condition}, with another save at the end of each target's turn.`;
  };
  const entry = addRollLog(sessionId, {
    roller,
    label: ability.name,
    expr: title,
    total: val,
    detail: (controlEffect || isBlindnessDeafness)
      ? controlDetail()
      : `${title}:${effectiveDmgDice ? ` ${val}${dmgType} damage [${dmgFaces}]` : ''}${note}`,
    description: ability.description || undefined,
    apply,
    // Animate the spell's damage roll once, at cast (e.g. Fireball's 8d6).
    ...(damageReveal ? {reveal:{...damageReveal,presentedLive:damagePresented}} : {}),
    hideMods: hidesMods(kind, entity.id),
  });
  // Fired at a single target (floating menu): a no-save (auto-hit) spell applies
  // now; a SAVE-for-half spell (often AOE) does NOT — its damage is applied per
  // target via "Apply damage" clicks, so it never auto-hits one creature.
  if (targetTokenIds?.length && entry.apply) {
    for (const tid of targetTokenIds) resolveForcedSave(sessionId, entry.id, tid);
  } else if ((controlEffect || isBlindnessDeafness) && targetTokenId && !(isFaerieFire || isEntangle || isSlow)) resolveForcedSave(sessionId, entry.id, targetTokenId);
  else if (entry.apply?.customEffect && targetTokenId && entry.apply.targetMode === 'single') resolveForcedSave(sessionId, entry.id, targetTokenId);
  else autoApplyToTarget(sessionId, entry, targetTokenId);
  return true;
}

/** Roll a PC's sheet spell/ability (slot spend handled by the caller). */
export function resolveAbilityRoll(
  sessionId: string,
  roller: string,
  character: Character,
  ability: SheetAbility,
  castLevel?: number,
  advantage?: Advantage,
  targetTokenId?: string,
  damageTypeChoice?: string,
  area?:SpellAreaPlacement, targetTokenIds?:string[],
  choiceWord?: string,
  rollOpts?: { freeCast?: boolean; autoResolveDamage?: boolean; fromTriggeredSpell?: boolean },
): boolean {
  if (character.sessionId !== sessionId) return false;
  if(area)return resolvePlacedSpell(sessionId,roller,'pc',character,ability,castLevel,area,placementOnly=>resolveSheetAbilityFor(sessionId,roller,'pc',{...character,stats:effectiveStats(character).scores},placementOnly?{...ability,roll:undefined,executionProfile:'manual'}:ability,castLevel,advantage,undefined,damageTypeChoice,area,undefined,choiceWord,rollOpts));
  return resolveSheetAbilityFor(
    sessionId,
    roller,
    'pc',
    // Effective scores so spell attack bonus + save DC reflect feat/item mods.
    { ...character, stats: effectiveStats(character).scores },
    ability,
    castLevel,
    advantage,
    targetTokenId,
    damageTypeChoice,
    undefined,
    targetTokenIds,
    choiceWord,
    rollOpts,
  );
}

/** Roll a MONSTER's sheet ability (CR-based DC/to-hit, no spell slots). */
export function resolveMonsterSheetAbility(
  sessionId: string,
  roller: string,
  monster: Monster,
  ability: SheetAbility,
  castLevel?: number,
  advantage?: Advantage,
  targetTokenId?: string,
  damageTypeChoice?: string,
  area?:SpellAreaPlacement, targetTokenIds?:string[],
  choiceWord?: string,
  rollOpts?: { freeCast?: boolean; autoResolveDamage?: boolean; fromTriggeredSpell?: boolean },
): boolean {
  if (monster.sessionId !== sessionId) return false;
  if(area)return resolvePlacedSpell(sessionId,roller,'monster',monster,ability,castLevel,area,placementOnly=>resolveSheetAbilityFor(sessionId,roller,'monster',monster,placementOnly?{...ability,roll:undefined,executionProfile:'manual'}:ability,castLevel,advantage,undefined,damageTypeChoice,area,undefined,choiceWord,rollOpts));
  return resolveSheetAbilityFor(
    sessionId,
    roller,
    'monster',
    monster,
    ability,
    castLevel,
    advantage,
    targetTokenId,
    damageTypeChoice,
    undefined,
    targetTokenIds,
    choiceWord,
    rollOpts,
  );
}

/** Resolve or dismiss a prompted free spell cast created by a weapon trigger (never spends a spell slot). */
export function resolveTriggeredSpell(
  sessionId: string,
  roller: string,
  payload: TriggeredSpellPayload,
): { ok: true } | { ok: false; reason: string } {
  const entry = getRollEntry(payload.rollId, sessionId);
  const offers = entry?.triggeredSpells;
  const offer = offers?.find((o) => o.id === payload.offerId);
  if (!entry || !offers || !offer) return { ok: false, reason: 'That triggered spell prompt is no longer available.' };
  if (offer.used || offer.dismissed) return { ok: false, reason: 'That triggered spell was already resolved.' };
  if (payload.dismiss) {
    setRollTriggeredSpells(payload.rollId, offers.map((o) => (o.id === offer.id ? { ...o, dismissed: true } : o)));
    return { ok: true };
  }
  const ab: SheetAbility = offer.dcOverride !== undefined && offer.ability.roll
    ? { ...offer.ability, roll: { ...offer.ability.roll, dc: offer.dcOverride } }
    : offer.ability;
  const defaultTarget = offer.targetMode === 'self' ? offer.attacker.tokenId : offer.target.tokenId;
  const targetId = payload.targetTokenIds?.length || payload.area ? undefined : (payload.targetTokenId ?? defaultTarget);
  const dmgChoice = payload.damageType ?? offer.damageType;
  const ok = offer.attacker.kind === 'pc'
    ? (() => {
        const ch = getCharacter(offer.attacker.refId);
        return ch
          ? resolveAbilityRoll(sessionId, roller, ch, ab, offer.castLevel ?? ab.level, undefined, targetId, dmgChoice, payload.area, payload.targetTokenIds, payload.commandWord, { freeCast: true, fromTriggeredSpell: true })
          : false;
      })()
    : (() => {
        const m = getMonster(offer.attacker.refId);
        return m
          ? resolveMonsterSheetAbility(sessionId, roller, m, ab, offer.castLevel ?? ab.level, undefined, targetId, dmgChoice, payload.area, payload.targetTokenIds, payload.commandWord, { freeCast: true, fromTriggeredSpell: true })
          : false;
      })();
  if (!ok) return { ok: false, reason: `Could not cast ${ab.name} with those targets.` };
  setRollTriggeredSpells(payload.rollId, offers.map((o) => (o.id === offer.id ? { ...o, used: true } : o)));
  return { ok: true };
}

/** The "Apply damage" payload for a save/damage roll (none for attack/heal or
 *  a damage roll with no dice). Save-only spells intentionally need no dice. */
function applyPayload(
  roll: AbilityRoll,
  amount: number,
  dc: number,
): RollEntry['apply'] {
  const custom = roll.customEffect && hasActiveCustomEffect(roll.customEffect) ? { customEffect: roll.customEffect } : {};
  if (roll.kind === 'save' && roll.save)
    return { amount: Math.max(0, amount), dc, save: roll.save, damageType: roll.damageType,
      ...(roll.saveDamage ? { saveDamage: roll.saveDamage } : {}),
      ...(roll.targetMode ? { targetMode: roll.targetMode } : {}),
      ...custom };
  if (roll.kind === 'damage' && (roll.dice || hasActiveCustomEffect(roll.customEffect)))
    return { amount: Math.max(0, amount), dc, damageType: roll.damageType,
      ...(roll.targetMode ? { targetMode: roll.targetMode } : {}),
      ...custom };
  return undefined;
}

export function materializeLiveDamage(sid:string,rollId:string):void {
  const e=getRollEntry(rollId,sid), live=e?.pending?.live;
  if(e?.pending?.shield)throw new Error('Waiting for the defender to cast Shield or pass.');
  if(!live||e?.pending?.done)return;
  if(live.kind==='weapon') {
    const args=live.args as Parameters<typeof resolveAttack>;
    const saved=live.fixed as {out:AttackOutcome;state:LiveWeaponState};
    if(!getToken(args[2])||!getToken(args[3]))throw new Error('The attacker or target is no longer on the map');
    if(!resolveAttack(...args.slice(0,10) as [string,string,string,string,number,Advantage?,boolean?,boolean?,string?,string?],{id:rollId,fixed:saved.out,state:saved.state}))
      throw new Error('The pending attack could not be completed');
  } else {
    const opts=live.args[0] as Parameters<typeof resolveTargetedSpellAttack>[0];
    if(!resolveTargetedSpellAttack({...opts,liveResume:{id:rollId,fixed:live.fixed as {face:number;detail:string;hit:boolean;crit:boolean;condBonus?:number;condNotes?:string[]}}}))
      throw new Error('The pending spell could not be completed');
  }
  // Preserve closed/expired feature offers instead of reopening them during damage.
  const current=getRollEntry(rollId,sid)!;
  if(current.pending)setRollPending(rollId,{...current.pending,
    hitOptions:e.pending?.hitOptions?current.pending.hitOptions:undefined,
    maneuver:e.pending?.maneuver?current.pending.maneuver:undefined});
  if(e.smite?.used&&current.smite)setRollSmite(rollId,{...current.smite,used:true});
}
