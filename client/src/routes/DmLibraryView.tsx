import { confirmAction } from '../lib/dialogs';
import { useEffect, useMemo, useState } from 'react';
import type { Character, CreatureTemplate, Monster } from '../../../shared/types';
import { useStore } from '../state/socket';
import { apiFetch } from '../lib/api';
import { templateToStatSheet } from '../lib/entities';
import { postSpawnRequest, spawnChannelSupported } from '../lib/spawnChannel';
import { SidePanel } from '../components/SidePanel';
import { StatBlock } from '../components/StatBlock';
import { TemplateEditor } from '../components/TemplateEditor';
import { LibrarySaveDialog } from '../components/LibrarySaveDialog';
import { NewCharacterForm } from '../components/NewCharacterForm';
import { LibraryCharacterPicker } from '../components/LibraryCharacterPicker';
import {
  CreatureCreator,
  createDefaultDraft,
  draftFromTemplate,
  payloadFromDraft,
  type CreatureDraft,
} from '../components/CreatureCreator';
import { CreatureCreatorGuide } from '../components/CreatureCreatorGuide';
import { RulebookViewer } from '../components/RulebookViewer';
import { AiStatus } from '../components/AiStatus';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { Toast } from '../components/Toast';
import type { CreatorField } from '../../../shared/creatureGuide';

function CreatureIcon({ icon }: { icon?: string }) {
  const [failed, setFailed] = useState(false);
  const image = !!icon && /^(?:\/|https?:\/\/|data:image\/|blob:)/i.test(icon);
  return (
    <span className="library-card-icon" aria-hidden="true">
      {image && !failed ? (
        <img src={icon} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : image ? (
        '\u{1F47E}'
      ) : (
        icon || '\u{1F47E}'
      )}
    </span>
  );
}

/** Tabs in the standalone DM Token & Monster Library window. */
type Source = 'session' | 'library' | 'find' | 'create' | 'characters';

const SOURCE_LABELS: { id: Source; label: string; hint: string }[] = [
  {
    id: 'session',
    label: 'This session',
    hint: 'Creatures & objects already added to this campaign — edit, craft 3D models, or place on the map.',
  },
  {
    id: 'library',
    label: 'Saved library',
    hint: 'Your cross-campaign bestiary. Add one to this session, clone it, or delete it for good.',
  },
  {
    id: 'find',
    label: 'Find new',
    hint: 'Search the SRD bestiary, or ask the AI for anything it does not have.',
  },
  {
    id: 'create',
    label: '✨ Create',
    hint: 'Create a custom creature, NPC, or interactive object with live D&D rulebook lore and CR guidance.',
  },
  {
    id: 'characters',
    label: 'Characters',
    hint: 'Create, load, unlock, remove, and place PCs or companion characters on the map.',
  },
];

/**
 * Standalone "Monster Library" window (second screen / monitor). Combines
 * session/library/SRD browsing with full token creation (creatures, objects,
 * PCs/NPCs, AI/SRD lookup, 2D/3D appearance, and a collapsible Reference & Lore
 * guide pulled from the D&D rulebook and existing creature library).
 */
export function DmLibraryView() {
  const snapshot = useStore((s) => s.snapshot)!;
  const createMonster = useStore((s) => s.createMonster);
  const deleteMonster = useStore((s) => s.deleteMonster);
  const unlockCharacter = useStore((s) => s.unlockCharacter);
  const deleteCharacter = useStore((s) => s.deleteCharacter);
  const notify = useStore((s) => s.notify);
  const setAiBusy = useStore((s) => s.setAiBusy);

  const [source, setSource] = useState<Source>('session');
  const [query, setQuery] = useState('');
  // Selection is per-source so switching tabs doesn't show a mismatched detail.
  const [pickedId, setPickedId] = useState<string | null>(null); // session template id
  const [pickedCharId, setPickedCharId] = useState<string | null>(null);
  const [picked, setPicked] = useState<CreatureTemplate | null>(null); // library/SRD entry
  const [remote, setRemote] = useState<CreatureTemplate[]>([]);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState<string | null>(null); // name we asked the map window to place
  const [saving, setSaving] = useState<Monster | null>(null);

  // Token creator draft + contextual guide state.
  const [draft, setDraft] = useState<CreatureDraft>(() => createDefaultDraft());
  const [activeField, setActiveField] = useState<CreatorField>('identity');
  const [guideOpenSignal, setGuideOpenSignal] = useState(0);
  const [pendingCreated, setPendingCreated] = useState<{
    baseName: string;
    placeOnMap: boolean;
    beforeIds: Set<string>;
  } | null>(null);

  const templates = snapshot.monsterTemplates as Monster[];
  const characters = snapshot.characters as Character[];

  // Discover AI availability once on mount so the Create tab knows too.
  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/creatures?q=')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && !Array.isArray(d)) setAiAvailable(!!d.aiAvailable);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Session & character lists filter client-side (they're already in the snapshot).
  const sessionHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? templates.filter((m) => m.name.toLowerCase().includes(q)) : templates;
  }, [templates, query]);

  const characterHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? characters.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.className ?? '').toLowerCase().includes(q) ||
            (c.race ?? '').toLowerCase().includes(q),
        )
      : characters;
  }, [characters, query]);

  // Library + SRD/AI are REST-backed; debounce like the left panel's typeahead.
  useEffect(() => {
    if (source !== 'library' && source !== 'find') return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const url =
          source === 'library'
            ? `/api/library/creatures?q=${encodeURIComponent(query)}`
            : `/api/creatures?q=${encodeURIComponent(query)}`;
        const res = await apiFetch(url);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        // The library route returns a bare array; /api/creatures wraps it.
        setRemote(Array.isArray(data) ? data : (data.results ?? []));
        if (!Array.isArray(data)) setAiAvailable(!!data.aiAvailable);
      } catch {
        /* offline / transient — leave the last results up */
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, source, busy]);

  // Auto-select (and optionally arm placement) when a newly created template arrives.
  useEffect(() => {
    if (!pendingCreated) return;
    const created = templates.find(
      (m) =>
        !pendingCreated.beforeIds.has(m.id) &&
        m.name.toLowerCase().startsWith(pendingCreated.baseName.toLowerCase()),
    );
    if (!created) return;
    setPendingCreated(null);
    setSource('session');
    setPickedId(created.id);
    setQuery('');
    if (pendingCreated.placeOnMap) {
      const ok = postSpawnRequest(snapshot.sessionCode, {
        kind: 'monster',
        refId: created.id,
        name: created.name,
      });
      setArmed(ok ? created.name : null);
      if (!ok) notify('This browser cannot hand off to the map window.');
      else notify(`${created.name} created — click the map window to place it.`);
    } else {
      notify(`${created.name} added to this session — edit stats or 3D model on the right.`);
    }
  }, [templates, pendingCreated, snapshot.sessionCode, notify]);

  const selectedTemplate = templates.find((m) => m.id === pickedId) ?? null;
  const selectedCharacter = characters.find((c) => c.id === pickedCharId) ?? null;

  const switchSource = (next: Source) => {
    setSource(next);
    setPicked(null);
    setPickedId(null);
    setPickedCharId(null);
    setRemote([]);
  };

  /** Ask the AI for a creature the local DBs don't have. */
  const askAi = async () => {
    const name = query.trim();
    if (!name || busy) return;
    setBusy(true);
    setAiBusy(true);
    notify(`✨ Asking AI for "${name}"…`);
    try {
      const res = await apiFetch('/api/creatures/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (res.ok) {
        const t = (await res.json()) as CreatureTemplate;
        setPicked(t);
        setRemote((r) => [t, ...r.filter((x) => x.name !== t.name)]);
        notify(`✨ ${t.name} ready — review it, then Add to session or Clone & customize.`);
      } else {
        notify(res.status === 403 ? 'DM secret required.' : 'No match, and AI is unavailable.');
      }
    } catch {
      notify('AI lookup failed.');
    } finally {
      setBusy(false);
      setAiBusy(false);
    }
  };

  /** Add the previewed SRD/library/AI creature to this session as a template. */
  const addToSession = (t: CreatureTemplate) => {
    createMonster({
      name: t.name,
      maxHp: t.maxHp,
      creatureType: t.creatureType,
      objectKind: t.objectKind,
      objectDc: t.objectDc,
      disposition: t.objectKind ? 'neutral' : undefined,
      modelType: t.modelType,
      modelColor: t.modelColor,
      visualTags: t.visualTags,
      level: t.level,
      armorClass: t.armorClass,
      speed: t.speed,
      darkvisionFt: t.darkvisionFt,
      stats: t.stats,
      resistances: t.resistances,
      immunities: t.immunities,
      weaknesses: t.weaknesses,
      actions: t.actions,
      abilities: t.abilities,
      sheetAbilities: t.sheetAbilities,
      crBaseline: t.crBaseline,
      weapons: t.weapons,
      icon: t.icon,
      // `Monster.source` has no 'library' member — a placed copy is 'manual'.
      source: t.source === 'library' ? 'manual' : t.source,
    });
    notify(`${t.name} added to this session — it's in your spawn list.`);
    switchSource('session');
    setQuery(t.name);
  };

  /** Remove a creature from the CROSS-CAMPAIGN library (not just this session). */
  const deleteFromLibrary = async (t: CreatureTemplate) => {
    if (
      !(await confirmAction({
        title: 'Delete library creature?',
        acceptLabel: 'Delete from library',
        danger: true,
        message: `Delete "${t.name}" from your saved library?\n\nThis removes it from EVERY campaign, not just this session. Creatures already added to a session are unaffected.`,
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/library/creatures/${encodeURIComponent(t.name)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setPicked(null);
        setRemote((r) => r.filter((x) => x.name !== t.name));
        notify(`${t.name} removed from the library.`);
      } else {
        notify(res.status === 403 ? 'DM secret required.' : 'Could not delete.');
      }
    } catch {
      notify('Could not delete.');
    } finally {
      setBusy(false);
    }
  };

  /** Arm the MAIN DM window to place a creature or PC token (it owns the map canvas). */
  const placeOnMap = (kind: 'monster' | 'pc', refId: string, name: string) => {
    const ok = postSpawnRequest(snapshot.sessionCode, {
      kind,
      refId,
      name,
    });
    setArmed(ok ? name : null);
    if (!ok) notify('This browser cannot hand off to the map window.');
  };

  const openCloneCreator = (t: CreatureTemplate | Monster) => {
    setDraft(draftFromTemplate(t));
    setActiveField(t.objectKind ? 'object' : 'identity');
    setSource('create');
    setGuideOpenSignal((n) => n + 1);
  };

  const handleSubmitDraft = async (placeAfter: boolean) => {
    const payload = payloadFromDraft(draft);
    setBusy(true);
    try {
      if (draft.saveToLibrary) {
        const res = await apiFetch('/api/library/creatures', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status === 409) {
          const overwrite = await confirmAction({
            title: 'Overwrite library creature?',
            acceptLabel: 'Overwrite',
            message: `"${payload.name}" already exists in your Saved Library. Overwrite it?`,
          });
          if (overwrite) {
            await apiFetch('/api/library/creatures?overwrite=true', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
          }
        } else if (!res.ok) {
          notify('Created in session, though saving to cross-campaign Library failed.');
        }
      }
      setPendingCreated({
        baseName: payload.name,
        placeOnMap: placeAfter,
        beforeIds: new Set(templates.map((m) => m.id)),
      });
      createMonster(payload);
    } finally {
      setBusy(false);
    }
  };

  const canPlace = spawnChannelSupported();

  return (
    <div className="data-view">
      <header className="data-top">
        <div>
          <strong>📚 Monster Library</strong>
          <span className="muted"> · {snapshot.sessionCode}</span>
        </div>
        <div className="library-tabs">
          {SOURCE_LABELS.map((s) => (
            <button
              key={s.id}
              className={`btn tiny ${source === s.id ? 'on' : ''}`}
              onClick={() => switchSource(s.id)}
              title={s.hint}
            >
              {s.label}
              {s.id === 'session' ? ` (${templates.length})` : s.id === 'characters' ? ` (${characters.length})` : ''}
            </button>
          ))}
        </div>
        {source !== 'create' && (
          <input
            className="library-search"
            placeholder={
              source === 'session'
                ? 'Filter this session…'
                : source === 'library'
                  ? 'Search your saved library…'
                  : source === 'characters'
                    ? 'Filter session characters…'
                    : 'Search the SRD, or type any creature for AI…'
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {source === 'find' && aiAvailable && (
          <button className="btn tiny" disabled={!query.trim() || busy} onClick={askAi}>
            ✨ AI
          </button>
        )}
        {source !== 'create' ? (
          <button
            className="btn tiny"
            onClick={() => {
              setDraft(createDefaultDraft());
              setActiveField('identity');
              setSource('create');
              setGuideOpenSignal((n) => n + 1);
            }}
            title="Open the full Token & Creature Creator"
          >
            + New token
          </button>
        ) : (
          <button
            className="btn tiny"
            onClick={() => setGuideOpenSignal((n) => n + 1)}
            title="Expand the collapsible D&D Reference & Lore panel"
          >
            📖 Reference Guide
          </button>
        )}
      </header>

      <div className="data-body">
        <div className="library-list-wrap">
          {source === 'create' ? (
            <CreatureCreator
              draft={draft}
              onChange={setDraft}
              onFocusField={setActiveField}
              aiAvailable={aiAvailable}
              onSubmit={(placeAfter) => void handleSubmitDraft(placeAfter)}
              onReset={() => {
                setDraft(createDefaultDraft());
                setActiveField('identity');
              }}
              canPlace={canPlace}
              busy={busy}
            />
          ) : (
            <div className="library-list">
              {source === 'session' &&
                sessionHits.map((m) => (
                  <button
                    key={m.id}
                    className={`library-card ${pickedId === m.id ? 'picked' : ''}`}
                    onClick={() => setPickedId(m.id)}
                  >
                    <CreatureIcon key={m.icon} icon={m.icon} />
                    <span className="library-card-name">{m.name}</span>
                    <span className="muted">
                      {m.creatureType || m.objectKind || 'creature'} · {m.maxHp} hp
                      {m.level ? ` · CR ${m.level}` : ''}
                    </span>
                  </button>
                ))}
              {(source === 'library' || source === 'find') &&
                remote.map((t) => (
                  <button
                    key={`${t.source}:${t.name}`}
                    className={`library-card ${picked?.name === t.name ? 'picked' : ''}`}
                    onClick={() => setPicked(t)}
                  >
                    <CreatureIcon key={t.icon} icon={t.icon} />
                    <span className="library-card-name">{t.name}</span>
                    <span className="muted">
                      {t.creatureType || 'creature'} · {t.maxHp} hp
                      {t.level ? ` · CR ${t.level}` : ''}
                    </span>
                    <span className={`library-src src-${t.source}`}>{t.source}</span>
                  </button>
                ))}
              {source === 'characters' &&
                characterHits.map((c) => (
                  <button
                    key={c.id}
                    className={`library-card ${pickedCharId === c.id ? 'picked' : ''}`}
                    onClick={() => setPickedCharId(c.id)}
                  >
                    <CreatureIcon key={c.icon} icon={c.icon || '🧙'} />
                    <span className="library-card-name">{c.name}</span>
                    <span className="muted">
                      {[c.race, c.className, `Lvl ${c.level}`, `${c.maxHp} hp`].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                ))}

              {source === 'session' && sessionHits.length === 0 && (
                <p className="muted">
                  {templates.length
                    ? 'No creature here matches that.'
                    : 'No creatures in this session yet — add one from Saved library, Find new, or ✨ Create.'}
                </p>
              )}
              {source === 'library' && remote.length === 0 && (
                <p className="muted">
                  {query.trim()
                    ? 'Nothing saved under that name.'
                    : 'Your library is empty. Use ✨ Create or “💾 Save to library” to build your reusable bestiary.'}
                </p>
              )}
              {source === 'find' && remote.length === 0 && (
                <p className="muted">
                  {query.trim()
                    ? aiAvailable
                      ? 'No local match — try ✨ AI.'
                      : 'No local match (AI is unavailable).'
                    : 'Type a name to search the SRD bestiary.'}
                </p>
              )}
              {source === 'characters' && characterHits.length === 0 && (
                <p className="muted">
                  {characters.length
                    ? 'No character matches that filter.'
                    : 'No characters in this session yet — create or load one in the right panel.'}
                </p>
              )}
            </div>
          )}
        </div>

        <SidePanel
          side="right"
          storageKey={
            source === 'create'
              ? `dm-library-guide:${snapshot.sessionCode}`
              : `dm-library-detail:${snapshot.sessionCode}`
          }
          defaultWidth={source === 'create' ? 380 : 320}
          collapsedLabel={source === 'create' ? 'Reference Guide' : 'Details'}
          openSignal={source === 'create' ? guideOpenSignal : undefined}
        >
          {source === 'create' ? (
            <CreatureCreatorGuide
              draft={draft}
              activeField={activeField}
              onSelectField={setActiveField}
              onApplyPatch={setDraft}
              onUseBase={(tmpl) => {
                setDraft((prev) => ({
                  ...draftFromTemplate(tmpl),
                  saveToLibrary: prev.saveToLibrary,
                }));
                notify(`Loaded "${tmpl.name}" into creator — customize freely.`);
              }}
              onCopyTraits={(tmpl) => {
                setDraft((prev) => {
                  const haveAction = new Set(prev.actions.map((a) => a.name.toLowerCase()));
                  const haveTrait = new Set(prev.abilities.map((a) => a.name.toLowerCase()));
                  const haveWeapon = new Set(prev.weapons.map((w) => w.name.toLowerCase()));
                  return {
                    ...prev,
                    actions: [
                      ...prev.actions,
                      ...tmpl.actions.filter((a) => !haveAction.has(a.name.toLowerCase())),
                    ],
                    abilities: [
                      ...prev.abilities,
                      ...tmpl.abilities.filter((a) => !haveTrait.has(a.name.toLowerCase())),
                    ],
                    weapons: [
                      ...prev.weapons,
                      ...(tmpl.weapons ?? []).filter((w) => !haveWeapon.has(w.name.toLowerCase())),
                    ],
                  };
                });
                notify(`Copied traits & actions from "${tmpl.name}".`);
              }}
            />
          ) : (
            <div className="panel">
              {source === 'session' && selectedTemplate && (
                <div className="panel-section">
                  <h3>{selectedTemplate.name}</h3>
                  <div className="dice-row">
                    <button
                      className="btn"
                      disabled={!canPlace}
                      onClick={() => placeOnMap('monster', selectedTemplate.id, selectedTemplate.name)}
                      title={
                        canPlace
                          ? 'Arms your main DM window — then click the map to drop it'
                          : 'Needs the map window open in the same browser'
                      }
                    >
                      ➕ Place on map
                    </button>
                    <button
                      className="btn tiny"
                      onClick={() => openCloneCreator(selectedTemplate)}
                      title="Open a copy in the Token Creator to make a variant"
                    >
                      🧬 Clone &amp; customize
                    </button>
                    <button
                      className="btn tiny"
                      onClick={() => setSaving(selectedTemplate)}
                      title="Save this creature to your cross-campaign library"
                    >
                      💾 Save to library
                    </button>
                    <button
                      className="btn tiny red"
                      onClick={async () => {
                        if (
                          await confirmAction({
                            title: 'Remove session creature?',
                            acceptLabel: 'Remove creature',
                            danger: true,
                            message: `Remove "${selectedTemplate.name}" from this session?`,
                          })
                        ) {
                          deleteMonster(selectedTemplate.id);
                          setPickedId(null);
                        }
                      }}
                    >
                      ✕ Remove
                    </button>
                  </div>
                  {armed === selectedTemplate.name && (
                    <p className="hint">
                      Now click your map window to drop {selectedTemplate.name}.
                    </p>
                  )}
                  <TemplateEditor monster={selectedTemplate} />
                </div>
              )}

              {(source === 'library' || source === 'find') && picked && (
                <div className="panel-section">
                  <h3>
                    <CreatureIcon key={picked.icon} icon={picked.icon} /> {picked.name}
                  </h3>
                  <div className="dice-row">
                    <button className="btn" disabled={busy} onClick={() => addToSession(picked)}>
                      ➕ Add to this session
                    </button>
                    <button
                      className="btn tiny"
                      disabled={busy}
                      onClick={() => openCloneCreator(picked)}
                      title="Open in Token Creator to customize stats, traits, art, or 3D model before adding"
                    >
                      🧬 Clone &amp; customize
                    </button>
                    {source === 'library' && (
                      <button
                        className="btn tiny red"
                        disabled={busy}
                        onClick={() => deleteFromLibrary(picked)}
                        title="Delete from the cross-campaign library"
                      >
                        🗑 Delete from library
                      </button>
                    )}
                  </div>
                  <p className="hint">
                    Add straight to the session, or Clone &amp; customize to tweak stats &amp; lore before adding.
                  </p>
                  <StatBlock
                    creature={templateToStatSheet(picked)}
                    subtitle={picked.creatureType}
                    levelLabel="CR"
                    monster
                  />
                </div>
              )}

              {source === 'characters' && (
                <>
                  {selectedCharacter ? (
                    <div className="panel-section">
                      <h3>{selectedCharacter.name}</h3>
                      <p className="muted">
                        {[selectedCharacter.race, selectedCharacter.className, `Level ${selectedCharacter.level}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <div className="dice-row">
                        <button
                          className="btn"
                          disabled={!canPlace}
                          onClick={() => placeOnMap('pc', selectedCharacter.id, selectedCharacter.name)}
                        >
                          ➕ Place on map
                        </button>
                        {selectedCharacter.ownerId && (
                          <button
                            className="btn tiny"
                            onClick={async () => {
                              if (
                                await confirmAction({
                                  title: 'Unlock character ownership?',
                                  acceptLabel: 'Unlock character',
                                  message: `Unlock ${selectedCharacter.name} so any player can claim it?`,
                                })
                              ) {
                                unlockCharacter(selectedCharacter.id);
                              }
                            }}
                          >
                            🔓 Unlock
                          </button>
                        )}
                        <button
                          className="btn tiny red"
                          onClick={async () => {
                            if (
                              await confirmAction({
                                title: 'Delete character?',
                                acceptLabel: 'Delete character',
                                danger: true,
                                message: `Remove ${selectedCharacter.name} from the session? This deletes the character and any of its tokens.`,
                              })
                            ) {
                              deleteCharacter(selectedCharacter.id);
                              setPickedCharId(null);
                            }
                          }}
                        >
                          ✕ Delete
                        </button>
                      </div>
                      {armed === selectedCharacter.name && (
                        <p className="hint">
                          Now click your map window to drop {selectedCharacter.name}.
                        </p>
                      )}
                      <StatBlock
                        creature={selectedCharacter}
                        subtitle={[selectedCharacter.race, selectedCharacter.className, `Lvl ${selectedCharacter.level}`]
                          .filter(Boolean)
                          .join(' · ')}
                        levelLabel="Level"
                      />
                    </div>
                  ) : (
                    <div className="panel-section">
                      <p className="muted">Select a character on the left to inspect or place on the map.</p>
                    </div>
                  )}
                  <div className="panel-section">
                    <h4>Create or Load Character</h4>
                    <div className="new-char-wrap">
                      <NewCharacterForm />
                      <LibraryCharacterPicker />
                    </div>
                  </div>
                </>
              )}

              {((source === 'session' && !selectedTemplate) ||
                ((source === 'library' || source === 'find') && !picked)) && (
                <div className="panel-section">
                  <p className="muted">{SOURCE_LABELS.find((s) => s.id === source)?.hint}</p>
                  <p className="muted">Pick a creature on the left to inspect it, or click ✨ Create above to build a new token.</p>
                </div>
              )}
            </div>
          )}
        </SidePanel>
      </div>

      {saving && <LibrarySaveDialog monster={saving} onClose={() => setSaving(null)} />}
      <RulebookViewer />
      <AiStatus />
      <ConnectionStatus />
      <Toast />
    </div>
  );
}
