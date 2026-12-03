import { MonsterAppearanceControl } from './MonsterAppearanceControl';
import type { Disposition, Monster } from '../../../shared/types';
import { useStore } from '../state/socket';
import { StatBlock } from './StatBlock';
import { IconTools } from './IconTools';
import { NumberInput } from './NumberInput';

/**
 * Pre-placement editor for a creature template (DM spawn list): adjust the full
 * stat block, AI-fill missing fields, and set the token image BEFORE placing.
 * Edits target the template, so every instance spawned afterwards inherits them.
 */
export function TemplateEditor({ monster }: { monster: Monster }) {
  const aiFillCreature = useStore((s) => s.aiFillCreature);
  const updateMonster = useStore((s) => s.updateMonster);
  const aiBusy = useStore((s) => s.aiBusy);
  const hasDc =
    monster.objectKind === 'trap' || monster.objectKind === 'door' || monster.objectKind === 'chest';

  return (
    <div className="template-editor">
      <h4>Token image</h4>
      <IconTools
        onApply={(icon) => updateMonster({ monsterId: monster.id, icon })}
      />
      <section aria-label="Token info">
        <h4>Token info</h4>
        <div className="template-meta-row">
          <label>
            Disposition{' '}
            <select
              aria-label="Template disposition"
              value={monster.disposition}
              onChange={(e) =>
                updateMonster({ monsterId: monster.id, disposition: e.target.value as Disposition })
              }
            >
              <option value="enemy">Enemy</option>
              <option value="neutral">Neutral</option>
              <option value="friendly">Friendly</option>
            </select>
          </label>
          {hasDc && (
            <label>
              {monster.objectKind === 'trap' ? 'Disarm DC ' : 'Lock DC '}
              <NumberInput
                aria-label="Object DC"
                min={1}
                max={30}
                value={monster.objectDc ?? 12}
                emptyFallback={12}
                onValueChange={(n) => {
                  if (n !== undefined) updateMonster({ monsterId: monster.id, objectDc: Math.max(1, n) });
                }}
              />
            </label>
          )}
        </div>
        <MonsterAppearanceControl monster={monster} />
        <StatBlock
          creature={monster}
          subtitle={monster.creatureType}
          identity={[
            { key: 'creatureType', label: 'Type', value: monster.creatureType },
          ]}
          levelLabel="CR"
          monster
          aiBusy={aiBusy}
          onAiFill={() => aiFillCreature(monster.id)}
          onSave={(patch) => updateMonster({ monsterId: monster.id, ...patch })}
        />
      </section>
      <p className="hint">Edits apply to every {monster.name} you place next.</p>
    </div>
  );
}
