import { lazy, Suspense, useEffect, useState } from 'react';
import { RestMenu } from './RestMenu';
import { useNavigate } from 'react-router-dom';
import type { StateSnapshot } from '../../../shared/types';
import type { BattlePlacement } from '../../../shared/battlePlacement';
import { useStore } from '../state/socket';
import { useCombatState, useCreature, useToken } from '../store/useGameStore';
import { SettingsModal } from './SettingsModal';
import { MusicModal } from './MusicModal';
import { MusicAudioHost } from './MusicAudioHost';
import { activeAmbientLayers } from '../../../shared/music';
import { isMusicMuted, setMusicMuted, subscribeMusicPrefs } from '../lib/musicPlayer';
import { APP_BUILD_INFO, ToolbarPerfStats } from './ToolbarPerfStats';
import { GuideModal } from './GuideModal';
import { RulebookViewer } from './RulebookViewer';
import { EditableName } from './EditableName';
import {useDmUiScale} from '../lib/useDmUiScale';
import {COMPACT_TOOLBAR_VIEWPORT,useCompactViewport} from '../lib/useCompactViewport';
import {CompactToolbarMenu} from './CompactToolbarMenu';
import '../compact-toolbar.css';

const BattlePlanner = lazy(() => import('./BattlePlanner').then(module => ({ default: module.BattlePlanner })));

/**
 * Shared top app bar: global actions (load session, settings, copy link) plus
 * the session info readout. Role-aware — players get info + leave only.
 */
export function TopToolbar({ snapshot, compactDm = false, placementPaused = false, onBattlePlace, onBattleResume }: {
  snapshot: StateSnapshot; compactDm?: boolean; placementPaused?: boolean;
  onBattlePlace?: (placement: BattlePlacement) => void; onBattleResume?: () => void;
}) {
  useDmUiScale();
  const compactToolbar=useCompactViewport(COMPACT_TOOLBAR_VIEWPORT);
  const disconnect = useStore((s) => s.disconnect);
  const renameSession = useStore((s) => s.renameSession);
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [battleOpen, setBattleOpen] = useState(false);
  const [musicMuted, setMusicMutedState] = useState(isMusicMuted());
  const [guideOpen, setGuideOpen] = useState(false);
  useEffect(() => subscribeMusicPrefs(() => setMusicMutedState(isMusicMuted())), []);
  const [hasRulebook, setHasRulebook] = useState(false);
  const openRulebook = useStore((s) => s.openRulebook);
  const endTurn = useStore((s) => s.endTurn);
  const mySocketId = useStore((s) => s.socket?.id);
  const combatState = useCombatState();
  const activeTurnTokenId = snapshot.activeTurnTokenId ?? combatState.activeTurnTokenId;
  const activeTurnToken = useToken(activeTurnTokenId);
  const activeTurnCreature = useCreature(activeTurnToken?.kind === 'pc' ? activeTurnToken.refId : null);
  const isDm = snapshot.role === 'dm';

  // A player may end their own turn: true when the active combatant is a PC
  // token claimed by this player. (The server enforces the same rule.)
  const myTurn =
    !isDm &&
    (snapshot.round || combatState.round) > 0 &&
    !!activeTurnTokenId &&
    (() => {
      const tok = activeTurnToken ?? snapshot.tokens.find((t) => t.id === activeTurnTokenId);
      if (!tok || tok.kind !== 'pc') return false;
      if (activeTurnCreature && 'claimedBy' in activeTurnCreature) {
        return activeTurnCreature.claimedBy === mySocketId;
      }
      return snapshot.characters.some(
        (c) => c.id === tok.refId && c.claimedBy === mySocketId,
      );
    })();

  // Show the Rulebook reader button only when the DM has uploaded one.
  useEffect(() => {
    if (!isDm) return;
    fetch('/api/rulebook')
      .then((r) => r.json())
      .then((b) => setHasRulebook(!!b))
      .catch(() => setHasRulebook(false));
  }, [isDm, settingsOpen]);

  const activeMap =
    snapshot.maps.find((m) => m.id === snapshot.activeMapId)?.name ?? '—';
  const prepping =
    isDm && snapshot.map && snapshot.map.id !== snapshot.activeMapId
      ? snapshot.map.name
      : null;
  const playerLink = `${location.origin}/join?code=${snapshot.sessionCode}`;

  const leave = () => {
    disconnect();
    navigate(isDm ? '/dm' : '/join');
  };

  const actions = (
<div className="topbar-actions">
        <button className="btn tiny" onClick={leave} title="Load or import another session">
          {isDm ? 'Load session' : 'Leave'}
        </button>
        <button
          className="btn tiny"
          onClick={() => setGuideOpen(true)}
          title="Controls & guide (desktop + mobile)"
        >
          ❔ Guide
        </button>
        {isDm && (
          <>
            <button
              className="btn tiny"
              onClick={() =>
                window.open(
                  `/dm/data?code=${snapshot.sessionCode}`,
                  '_blank',
                  'noopener',
                )
              }
              title="Open the battlefield dashboard in a new window (second screen / tablet)"
            >
              🗔 Data view
            </button>
            <button
              className="btn tiny"
              onClick={() =>
                window.open(
                  `/dm/library?code=${snapshot.sessionCode}`,
                  '_blank',
                  'noopener',
                )
              }
              title="Browse creatures in a new window: this session, your saved library, and SRD/AI search"
            >
              📚 Monsters
            </button>
            {onBattlePlace && <button className="btn tiny" type="button" onClick={() => {
              if (placementPaused) onBattleResume?.();
              setBattleOpen(true);
            }}>Battle planner</button>}
            {hasRulebook && (
              <button
                className="btn tiny"
                onClick={() => openRulebook()}
                title="Read / search the uploaded rulebook"
              >
                📖 Rulebook
              </button>
            )}
            <RestMenu />
            <button
              className="btn tiny"
              onClick={() => navigator.clipboard?.writeText(playerLink)}
              title="Copy the player join link"
            >
              Copy player link
            </button>
          </>
        )}
      </div>
  );

  return (
    <header className={`topbar${compactToolbar||isDm?' compact-topbar':''}`}>
      <strong title={`DnD-App ${APP_BUILD_INFO.version} (${APP_BUILD_INFO.commit})`}>{isDm ? 'DM' : 'Player'}</strong>
      <span className="session-title">
        {isDm ? (
          <EditableName
            value={snapshot.sessionName}
            onSave={renameSession}
            title="Rename campaign"
          />
        ) : (
          snapshot.sessionName
        )}
      </span>
      <span className="code">Code: {snapshot.sessionCode}</span>
      {snapshot.round > 0 && (
        <span className="round-chip" title="Combat round">
          Round {snapshot.round}
        </span>
      )}
      {myTurn && (
        <button
          className="btn tiny end-turn"
          onClick={endTurn}
          title="End your turn and advance initiative"
        >
          ⏭ End turn
        </button>
      )}
      <span className="active-map">
        {isDm ? 'Active' : 'Map'}: {isDm ? activeMap : snapshot.map?.name ?? '—'}
        {prepping && <em> · prepping: {prepping}</em>}
      </span>

      {/* The map's Measure/Scale/Fog menus are portaled in here by MapStage. */}
      <div id="map-tool-slot" className="map-tool-slot" />

      {compactToolbar && isDm ? <div className="toolbar-session-menu">
        <CompactToolbarMenu label="Campaign menu" shortLabel="Campaign">
          <div className="compact-session-info">
            {snapshot.sessionName}<br/>Code: {snapshot.sessionCode}<br/>Active: {activeMap}
            {prepping&&<><br/>Prepping: {prepping}</>}
            {snapshot.round>0&&<><br/>Round {snapshot.round}</>}
          </div>
          {actions}
        </CompactToolbarMenu>
      </div> : compactDm && isDm ? (
        <details className="dm-campaign-menu">
          <summary className="btn" aria-label="Campaign menu">Campaign <span aria-hidden="true">&#8964;</span></summary>
          {actions}
        </details>
      ) : actions}

      <ToolbarPerfStats />
      {(() => {
        const musicPlaying = !!(snapshot.music && snapshot.music.source !== 'none' && snapshot.music.playing);
        const ambientCount = activeAmbientLayers(snapshot.music?.ambience).length;
        const anyAudio = musicPlaying || ambientCount > 0;
        const chipLabel = musicPlaying
          ? snapshot.music!.title || 'Music'
          : `Ambience (${ambientCount})`;
        return (
          <>
            {anyAudio && (
              <button
                type="button"
                className={`btn tiny music-now-chip ${musicMuted ? 'muted-chip' : ''}`}
                onClick={() => setMusicMuted(!musicMuted)}
                title={
                  musicMuted
                    ? `Audio muted (${chipLabel}) — click to unmute`
                    : `Playing: ${chipLabel} — click to mute locally`
                }
              >
                {musicMuted ? '🔇' : musicPlaying ? '🎵' : '🌧'}{' '}
                <span className="music-now-chip-title">{chipLabel}</span>
              </button>
            )}
            {isDm && (
              <button
                className={`btn tiny dm-music-trigger ${anyAudio ? 'playing' : ''}`}
                type="button"
                aria-label="Ambiance Music"
                title="Ambiance Music Studio (Ambience Soundboard, AI Lyria 3, Library, YouTube)"
                onClick={() => setMusicOpen(true)}
              >
                <span aria-hidden="true">🎵</span>
                <span className="dm-settings-label"> Music</span>
              </button>
            )}
          </>
        );
      })()}
      {isDm && <button className="btn tiny dm-settings-trigger" type="button" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen(true)}><span aria-hidden="true">&#9881;</span><span className="dm-settings-label"> Settings</span></button>}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {musicOpen && isDm && <MusicModal snapshot={snapshot} onClose={() => setMusicOpen(false)} />}
      {battleOpen && isDm && onBattlePlace && <Suspense fallback={null}>
        <BattlePlanner key={snapshot.sessionCode} snapshot={snapshot} onClose={() => setBattleOpen(false)} onPlace={onBattlePlace} paused={placementPaused} />
      </Suspense>}
      {guideOpen && <GuideModal onClose={() => setGuideOpen(false)} />}
      {isDm && <RulebookViewer />}
      <MusicAudioHost music={snapshot.music} />
    </header>
  );
}
