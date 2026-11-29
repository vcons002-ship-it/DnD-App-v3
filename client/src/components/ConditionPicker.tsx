import { useState } from 'react';
import type { Condition, TokenKind } from '../../../shared/types';
import { conditionRule } from '../../../shared/conditionRules';
import { exhaustionLevel } from '../../../shared/spellBuffs';
import { STANDARD_CONDITIONS } from '../lib/conditions';
import { useStore } from '../state/socket';

type Props = {
  kind: TokenKind;
  refId: string;
  conditions: Condition[];
  /**
   * Players: collapse the chip/add editor by default (under a "Conditions"
   * header), but keep the list of ACTIVE conditions always visible below it.
   */
  collapsibleEditor?: boolean;
};

/** Multi-select standard conditions + buff/nerf/concentration toggles. */
export function ConditionPicker({ kind, refId, conditions, collapsibleEditor = false }: Props) {
  const setCondition = useStore((s) => s.setCondition);
  const clearCondition = useStore((s) => s.clearCondition);
  const [custom, setCustom] = useState('');

  const active = (label: string) =>
    conditions.find((c) => c.label.toLowerCase() === label.toLowerCase());

  const toggleStandard = (label: string) => {
    const existing = active(label);
    if (existing) clearCondition(kind, refId, existing.id);
    else setCondition(kind, refId, { label, aura: 'red', isConcentration: false });
  };

  const addCustom = (aura: 'green' | 'red') => {
    const label = custom.trim() || (aura === 'green' ? 'Buff' : 'Nerf');
    setCondition(kind, refId, { label, aura, isConcentration: false });
    setCustom('');
  };

  const concentration = conditions.find((c) => c.isConcentration);
  const toggleConcentration = () => {
    if (concentration) clearCondition(kind, refId, concentration.id);
    else
      setCondition(kind, refId, {
        label: 'Concentration',
        aura: 'blue',
        isConcentration: true,
      });
  };

  const exhConds = conditions.filter((c) => !c.isConcentration && /^exhaustion\b/i.test(c.label.trim()));
  const exhLevel = exhaustionLevel({ conditions });
  const setExhaustion = (nextLevel: number) => {
    const clamped = Math.max(0, Math.min(6, nextLevel));
    for (const c of exhConds) clearCondition(kind, refId, c.id);
    if (clamped > 0) setCondition(kind, refId, { label: `Exhaustion ${clamped}`, aura: 'red', isConcentration: false });
  };

  // The chip grid + concentration toggle + custom buff/nerf — collapsed for
  // players, always shown for the DM.
  const editor = (
    <>
      <div className="cond-grid">
        {STANDARD_CONDITIONS.map((label) => {
          const act = active(label);
          return (
            <button
              key={label}
              className={`chip ${act ? 'chip-on red' : ''}`}
              onClick={() => toggleStandard(label)}
              title={conditionRule(label) || undefined}
            >
              {label}
              {act?.round ? <span className="cond-turn"> (T{act.round})</span> : ''}
            </button>
          );
        })}
      </div>

      <div className="dice-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button
          className={`chip ${concentration ? 'chip-on blue' : ''}`}
          onClick={toggleConcentration}
        >
          Concentration
        </button>
        {exhLevel > 0 ? (
          <span className="dice-row" style={{ gap: 2 }} title={conditionRule('Exhaustion')}>
            <button type="button" className="btn tiny" aria-label="Decrease Exhaustion" onClick={() => setExhaustion(exhLevel - 1)}>−</button>
            <button type="button" className="chip chip-on red" onClick={() => setExhaustion(0)}>Exhaustion {exhLevel}</button>
            <button type="button" className="btn tiny" aria-label="Increase Exhaustion" disabled={exhLevel >= 6} onClick={() => setExhaustion(exhLevel + 1)}>+</button>
          </span>
        ) : (
          <button
            type="button"
            className="chip"
            title={conditionRule('Exhaustion')}
            onClick={() => setExhaustion(1)}
          >
            Exhaustion
          </button>
        )}
      </div>

      <div className="buff-row">
        <input
          placeholder="custom buff/nerf text"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
        <button className="btn green" onClick={() => addCustom('green')}>
          Buff
        </button>
        <button className="btn red" onClick={() => addCustom('red')}>
          Nerf
        </button>
      </div>
    </>
  );

  return (
    <div className="conditions">
      {collapsibleEditor ? (
        <details className="collapse-section">
          <summary className="collapse-head">Conditions</summary>
          {editor}
        </details>
      ) : (
        editor
      )}

      {conditions.length > 0 && (
        <ul className="cond-active">
          {conditions.map((c) => (
            <li key={c.id} title={conditionRule(c.label) || undefined}>
              <span className={`dot ${c.aura}`} />
              {c.customText ? `${c.label}: ${c.customText}` : c.label}
              {c.round ? <span className="cond-turn"> (T{c.round})</span> : ''}
              <button className="x" onClick={() => clearCondition(kind, refId, c.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
