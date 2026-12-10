import {PlayerDamagePrompt} from '../components/PlayerDamagePrompt';
import {MapLoadingBar} from '../components/MapLoadingBar';
import { MarkTransferPrompt } from '../components/MarkTransferPrompt';
import { ChromaticOrbPrompt } from '../components/ChromaticOrbPrompt';
import { TriggeredSpellPrompt } from '../components/TriggeredSpellPrompt';
import { CombatMoments } from '../components/CombatMoments';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/socket';
import { MapStage } from '../canvas/MapStage';
import { DmPanel } from '../components/DmPanel';
import { InitiativePanel } from '../components/InitiativePanel';
import { SelectedTokenPanel } from '../components/SelectedTokenPanel';
import { BulkActionsPanel } from '../components/BulkActionsPanel';
import { DicePanel } from '../components/DicePanel';
import { DmWorkspace } from '../components/DmWorkspace';
import '../dm-fantasy.css';
import { PlacementBanner } from '../components/PlacementBanner';
import { ConnectionStatus } from '../components/ConnectionStatus';
import { Toast } from '../components/Toast';
import { RollRevealOverlay } from '../components/RollRevealOverlay';
import { AiStatus } from '../components/AiStatus';
import { TopToolbar } from '../components/TopToolbar';
import { useSelection } from '../lib/useSelection';
import { useSpawnRequests } from '../lib/spawnChannel';
import { resolveToken } from '../lib/entities';
import type { BattlePlacement } from '../../../shared/battlePlacement';

type BattleDrop = BattlePlacement & { mapId: string };

export function DmView() {
  const snapshot = useStore((s) => s.snapshot);
  const spawnToken = useStore((s) => s.spawnToken);
  const notify = useStore((s) => s.notify);
  const moveToken = useStore((s) => s.moveToken);
  const deleteToken = useStore((s) => s.deleteToken);
  const undo = useStore((s) => s.undo);
  const rightPanelNudge = useStore((s) => s.rightPanelNudge);
  const nudgeRightPanel = useStore((s) => s.nudgeRightPanel);
  const teleportingTokenIds = useStore((s) => s.teleportingTokenIds);
  const setTeleportingTokens = useStore((s) => s.setTeleportingTokens);
  const { selectedIds, setSelectedIds, handleSelect, handleMove, primaryId } =
    useSelection(snapshot, snapshot ? `dm-sel-${snapshot.sessionCode}` : undefined);
  const [pending, setPending] = useState<{
    kind: 'pc' | 'monster';
    refId: string;
  } | null>(null);
  const [battleDrop, setBattleDrop] = useState<BattleDrop | null>(null);
  const [dropping, setDropping] = useState(false);
  const inFlightDrop = useRef(false);
  const teleportTokens = useMemo(
    () => (snapshot ? snapshot.tokens.filter((t) => teleportingTokenIds.includes(t.id)) : []),
    [snapshot, teleportingTokenIds],
  );

  // The standalone Monster Library window has no map canvas, so its "Place on
  // map" hands off to us: arm the same placement flow the left panel uses and
  // the DM clicks the exact spot here.
  useSpawnRequests(snapshot?.sessionCode, (req) => {
    if (battleDrop) return;
    setPending({ kind: req.kind === 'pc' ? 'pc' : 'monster', refId: req.refId });
  });

  const resumeBattle = () => { if (!inFlightDrop.current) setBattleDrop(null); };
  const armBattle = (placement: BattlePlacement) => {
    if (!placement.mapId) return;
    setTeleportingTokens([]);
    setPending({ kind: 'monster', refId: placement.refId });
    setBattleDrop({ ...placement, mapId: placement.mapId });
  };

  useEffect(() => {
    if (battleDrop && snapshot?.map?.id !== battleDrop.mapId) {
      setBattleDrop(null);
      setPending(null);
    }
  }, [battleDrop, snapshot?.map?.id]);

  const placeBattleToken = async (placement: BattleDrop, x: number, y: number) => {
    if (inFlightDrop.current || !placement.remaining) return;
    const socket = useStore.getState().socket;
    if (!socket?.connected) { notify('Reconnect before placing battle creatures.'); return; }
    const socketId = socket.id;
    const placementId = crypto.randomUUID();
    const payload = { placementId, mapId: placement.mapId, kind: 'monster' as const, refId: placement.refId, x, y };
    inFlightDrop.current = true;
    setDropping(true);
    try {
      const send = () => socket.timeout(5000).emitWithAck('token:spawn', payload);
      const result = await send().catch(() => socket.connected && socket.id === socketId ? send() : { ok: false });
      if (!result.ok) { notify('Could not confirm placement. Check the map before retrying.'); return; }
      setBattleDrop(current => current === placement ? { ...placement, remaining: placement.remaining - 1 } : current);
      if (placement.remaining === 1) setPending(current => current?.refId === placement.refId ? null : current);
    } catch { notify('Could not confirm placement. Check the map before retrying.'); }
    finally { inFlightDrop.current = false; setDropping(false); }
  };

  // "Next turn" hands the DM the creature whose turn it is: selected (so the
  // Combat section and the right-click menu attack AS it) and brought into view.
  // Only DM-run turns (monsters, unclaimed PCs) and only on a CHANGE — joining
  // or reconnecting mid-combat never steals the current selection.
  const [focusRequest, setFocusRequest] = useState<{ tokenId: string; nonce: number } | null>(null);
  const lastTurn = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!snapshot) return; // start tracking from the first real snapshot
    const turn = snapshot.activeTurnTokenId ?? null;
    const previous = lastTurn.current;
    lastTurn.current = turn;
    if (previous === undefined || !turn || turn === previous) return;
    const token = snapshot.tokens.find((t) => t.id === turn);
    if (!token) return;
    const dmRuns = token.kind === 'monster' ||
      (token.kind === 'pc' && !snapshot.characters.find((c) => c.id === token.refId)?.claimedBy);
    if (!dmRuns) return;
    setSelectedIds([token.id]);
    setFocusRequest({ tokenId: token.id, nonce: Date.now() });
    nudgeRightPanel(); // open the inspector, like clicking the token on the map
  }, [snapshot, setSelectedIds, nudgeRightPanel]);

  const selectedToken = useMemo(
    () => snapshot?.tokens.find((t) => t.id === primaryId) ?? null,
    [snapshot, primaryId],
  );

  // Delete / Backspace removes the current selection (DM only).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      // Don't hijack Delete/Backspace while the user is editing any field or a dialog is open.
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (document.querySelector('.modal-backdrop, .popover-backdrop, .data-modal-backdrop, dialog[open], [role="dialog"], [role="alertdialog"]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length) {
        selectedIds.forEach((id) => deleteToken(id));
        setSelectedIds([]);
      }
      // Ctrl/Cmd+Z (without Shift/Alt) undoes the last destructive action (server-side stack).
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Escape') {
        if (battleDrop && inFlightDrop.current) return;
        if (battleDrop && !inFlightDrop.current) setBattleDrop(null);
        setPending(null);
        setTeleportingTokens([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedIds, deleteToken, setSelectedIds, undo, setTeleportingTokens, battleDrop]);

  useEffect(() => { window.scrollTo(0, 0); }, [snapshot?.map?.id]);
  if (!snapshot) return <div className="loading"><MapLoadingBar mode="screen" label="Opening Campaign…" /></div>;

  return (
    <div className="layout dm-fantasy">
      <TopToolbar snapshot={snapshot} compactDm placementPaused={!!battleDrop} onBattlePlace={armBattle} onBattleResume={() => {
        resumeBattle();
        if (!inFlightDrop.current) setPending(null);
      }} />

      <div className="body">
        <div id="dm-turn-announcement" className="dm-turn-announcement" />
        <main className="center">
          {snapshot.undoLabel && (
            <button
              className="btn tiny dm-undo"
              style={{ position: 'absolute', top: 8, right: 8, zIndex: 6 }}
              onClick={undo}
              title="Reverse the last destructive action (Ctrl+Z)"
            >
              ↶ Undo {snapshot.undoLabel.toLowerCase()}
            </button>
          )}
          {battleDrop && snapshot.map?.id === battleDrop.mapId && (
            <div className="place-banner" role="status">
              <span className="place-banner-text">{battleDrop.remaining
                ? <><strong>{battleDrop.name}</strong> · {battleDrop.remaining} left. Tap the map to place one.</>
                : <>Finished placing <strong>{battleDrop.name}</strong>.</>}</span>
              <button className="btn tiny" disabled={dropping} onClick={() => { resumeBattle(); setPending(null); }}>Back to battle planner</button>
            </div>
          )}
          {!battleDrop && pending && snapshot.map && (
            <PlacementBanner
              snapshot={snapshot}
              pending={pending}
              onCancel={() => setPending(null)}
            />
          )}
          {!pending && teleportTokens.length > 0 && snapshot.map && (
            <div className="place-banner" role="status">
              <span className="place-banner-text">
                ✦ Teleporting <strong>{teleportTokens.map((t) => resolveToken(snapshot, t).name).join(', ')}</strong> — click the map (or drag) to place without exploring in between.
              </span>
              <button className="btn tiny" onClick={() => setTeleportingTokens([])} title="Cancel teleport (Esc)">
                ✕ Cancel
              </button>
            </div>
          )}
          <MapStage
            snapshot={snapshot}
            draggableTokens
            selectedIds={selectedIds}
            activeTurnTokenId={snapshot.activeTurnTokenId}
            onSelectToken={handleSelect}
            onSelectTokens={setSelectedIds}
            onMoveToken={handleMove}
            focusRequest={focusRequest}
            onPlaceAt={
              battleDrop ? (snapshot.map?.id === battleDrop.mapId && battleDrop.remaining ? (x, y) => void placeBattleToken(battleDrop, x, y) : undefined)
              : pending && snapshot.map
                ? (x, y) =>
                    spawnToken(snapshot.map!.id, pending.kind, pending.refId, x, y)
                : teleportTokens.length > 0 && snapshot.map
                  ? (x, y) => {
                      const anchor = teleportTokens[0];
                      for (const t of teleportTokens) {
                        moveToken(t.id, x + (t.x - anchor.x), y + (t.y - anchor.y), undefined, 'relocate');
                      }
                      setTeleportingTokens([]);
                    }
                  : undefined
            }
          />
        </main>

        <DmWorkspace
          snapshot={snapshot}
          selectedToken={selectedToken}
          selectionCount={selectedIds.length}
          openSignal={rightPanelNudge}
          pending={pending}
          mapsAndCreatures={(section) => (
            <DmPanel snapshot={snapshot} section={section} pending={pending}
              onPickSpawn={(kind, refId) => {
                if (battleDrop) return;
                setPending(cur => cur?.refId === refId ? null : { kind, refId });
              }} />
          )}
          initiative={<InitiativePanel snapshot={snapshot} selectedTokenId={primaryId}
            onSelectToken={t => handleSelect(t, false)} />}
          chat={<DicePanel snapshot={snapshot} speakAsTokenId={primaryId} compact />}
          inspector={selectedIds.length > 1 ? (
            <BulkActionsPanel snapshot={snapshot} selectedIds={selectedIds}
              onClearSelection={() => setSelectedIds([])} />
          ) : selectedToken ? (
            <SelectedTokenPanel snapshot={snapshot} token={selectedToken} selectedIds={selectedIds} />
          ) : <div className="dm-empty"><h3>No token selected</h3><p>Select a figure or creature on the battlefield to manage its health, actions, and sheet.</p></div>}
        />
      </div>
      <AiStatus />
      <ConnectionStatus />
      <RollRevealOverlay />
      <PlayerDamagePrompt />
      <CombatMoments />
      <ChromaticOrbPrompt />
      <TriggeredSpellPrompt />
      <MarkTransferPrompt />
      <Toast />
    </div>
  );
}
