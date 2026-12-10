import type {AssetJob} from '../../../shared/assetProduction.js';

/** Base diameter is 1 unit, displayed 4 ft wide for a default Medium PC.
 * 1.45 units + the .055 base gives a ~6 ft standing silhouette. This keeps
 * generated heroes below the deliberately tall Druk/Vanec sculpts. */
export function productionTargetHeight(job:Pick<AssetJob,'sourceCharacterId'|'subjectFamily'|'heightInches'>):number {
  if(!job.sourceCharacterId)return 1.6;
  if(job.heightInches)return job.heightInches/48;
  return /\b(gnome|halfling)\b/i.test(job.subjectFamily??'') ? .95 : 1.45;
}

const NATURAL_ONLY_WEAPONS_RE = /^(?:unspecified|none|bite|claws?|gore|hooves|hoof|horns?|tusks?|tail|slam|fist|fists|sting|tentacles?|talons?|beak|pincers?|pseudopod|constrict|rock|web|breath|acid|poison|ram|trample|kick|wing|wings)(?:\s*\([^)]*\))?$/i;

function carriesManufacturedWeapon(job: AssetJob): boolean {
  if (job.sourceCharacterId) return true;
  const brief = job.artBrief ?? '';
  if (/\bHeld weapon:\s*\S+/i.test(brief)) return true;
  const weaponsMatch = brief.match(/\bWeapons:\s*([^\n.]+)/i);
  if (!weaponsMatch) return false;
  const items = weaponsMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
  return items.some((item) => !NATURAL_ONLY_WEAPONS_RE.test(item));
}

/** Reference clarity matters more than cinematic illustration for reconstruction. */
export function referenceArtPrompt(job:AssetJob,{transparent=false}={}):string {
  const background=transparent?'Isolate the silhouettes on a transparent background. No cast shadows.':'Plain white background.';
  if (job.objectKind) {
    const door = job.objectKind === 'door' ? 'Show the same closed door in every view, standing upright, including its hinge and handle placement.' : '';
    return `Generate an orthographic four-view turnaround sheet of one realistic inanimate fantasy tabletop prop for 3D reconstruction. Use this description: ${JSON.stringify(job.artBrief??job.objectKind)}. ${door} Render exactly four equal square panels in a 2 by 2 layout: top left straight front, top right straight back, bottom left left profile, bottom right right profile. Each view shows the same complete object from ground contact to top, with the same dimensions, proportions, orientation, materials and construction. Center each view with clear margin on all sides. Use soft neutral lighting and clear silhouettes. ${background} No creatures, figures, floor, display base, stand, scenery, text, panel borders, magic or extra objects.`;
  }
  const subject=(job.subjectFamily??job.family).replaceAll('-',' ');
  const isHero = !!job.sourceCharacterId;
  const hasWeapon = carriesManufacturedWeapon(job);

  const subjectLine = isHero
    ? `Four-view orthographic reference sheet of one ${subject} Dungeons & Dragons 5e fantasy character for 3D reconstruction.`
    : `Four-view orthographic reference sheet of one canonical Dungeons & Dragons 5e (D&D 5e) ${subject} monster for 3D reconstruction. Follow official D&D 5e Monster Manual anatomy, body plan, and iconic features for this creature rather than unrelated mythology.`;

  const anatomy = isHero
    ? 'Follow the hero’s species, class, appearance and equipment.'
    : /^(owlbear|brown bear)$/.test(subject)
    ? `A four-legged ${subject} with animal anatomy; no clothing or weapons.`
    : hasWeapon
    ? 'Use canonical D&D 5e anatomy for this creature and include only the equipment listed in the brief.'
    : 'Use canonical D&D 5e creature anatomy (quadrupedal if the D&D 5e monster is four-legged). Do not add handheld weapons, shields, or humanoid clothing.';

  const poseLine = hasWeapon
    ? 'Honor the Held weapon field; stow other weapons. A battle-ready stance, balanced footing and weapon held ready for combat, with limbs and weapon clearly distinguishable.'
    : 'A natural battle-ready stance with balanced footing and all limbs clearly distinguishable.';

  const framingLine = hasWeapon
    ? 'Full body including feet and weapon, centered with clear margin on every side.'
    : 'Full body including feet/hooves and tail, centered with clear margin on every side.';

  return `${subjectLine} Realistic sculpted anatomy, natural proportions and face, clearly defined solid forms and believable skin, scales, fur, cloth, leather and metal. Restrained surface detail, crisp focus. No cartoon, chibi, cel shading or oversized head. ${anatomy} Use this data as visual reference: ${JSON.stringify(job.artBrief??'')}. ${poseLine} Strictly dead-on orthographic views only (no three-quarter angles): exactly four equal square panels in a 2 by 2 layout — top left straight front facing camera, top right straight back, bottom left flat left side profile facing left, bottom right flat right side profile facing right. Same subject, scale, proportions, clothing, equipment and pose in every view. ${framingLine} Soft even neutral studio lighting, minimal shadows, no dramatic highlights. ${background} No base, scenery, text, panel borders or magical effects.`;
}
