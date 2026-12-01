import { describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import {
  BLOCK_WHEN_OFFLINE_EVENTS,
  CONTROL_EVENTS,
  EPHEMERAL_EVENTS,
  installPostJoinEmitGate,
} from './socketReconnectQueue.js';

type SentCall = {
  event: string;
  args: unknown[];
  flagsSnapshot: Record<string, unknown>;
};

function makeMockSocket(initialConnected = false) {
  const sent: SentCall[] = [];
  const mock = {
    connected: initialConnected,
    sendBuffer: [] as unknown[],
    flags: {} as Record<string, unknown>,
    emit(event: string, ...args: unknown[]) {
      sent.push({
        event,
        args,
        flagsSnapshot: { ...mock.flags },
      });
      mock.flags = {};
      return mock;
    },
  };
  return {
    socket: mock,
    sent,
  };
}

describe('socketReconnectQueue', () => {
  it('holds non-burst offline emits until markJoinedAndFlush() so join always precedes queued actions', () => {
    const { socket, sent } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);

    // Queue non-burst mutations while offline
    socket.emit('token:move', { tokenId: 't1', x: 150, y: 200 });
    socket.emit('condition:set', { kind: 'monster', refId: 'm1', condition: { label: 'Prone', aura: 'red', isConcentration: false } });

    // Never leaks into Socket.IO's transport sendBuffer before join ack
    expect(socket.sendBuffer).toHaveLength(0);
    expect(sent).toHaveLength(0);
    expect(gate.pendingCount()).toBe(2);

    // Transport connects, join goes out first (before markJoinedAndFlush)
    socket.connected = true;
    socket.emit('join', { sessionCode: 'ABCD' });
    expect(sent.map((c) => c.event)).toEqual(['join']);

    // Join ack succeeds; DM staged map asserted raw, then queued actions flush in FIFO order
    gate.emitRaw('map:select', { mapId: 'staged-2' });
    gate.markJoinedAndFlush();

    expect(gate.isJoined()).toBe(true);
    expect(gate.pendingCount()).toBe(0);
    expect(sent.map((c) => c.event)).toEqual([
      'join',
      'map:select',
      'token:move',
      'condition:set',
    ]);
  });

  it('clears pre-existing sendBuffer packets via clearTransportBuffer()', () => {
    const { socket } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);
    socket.sendBuffer.push({ type: 2, data: ['stale:event'] });

    gate.clearTransportBuffer();
    expect(socket.sendBuffer).toHaveLength(0);
  });

  it('drops ephemeral events while offline/unjoined and clears stray timeout flags', () => {
    const { socket, sent } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);

    for (const ev of EPHEMERAL_EVENTS) {
      socket.flags = { timeout: 5000 };
      socket.emit(ev, { x: 1 });
      expect(socket.flags).toEqual({});
    }
    expect(gate.pendingCount()).toBe(0);

    // Connected at transport level, but before join ack: still dropped
    socket.connected = true;
    socket.emit('token:drag', { tokenId: 't1', x: 10, y: 20 });
    expect(gate.pendingCount()).toBe(0);
    expect(sent).toHaveLength(0);

    // Control events always pass through regardless of joined status
    socket.connected = false;
    for (const ev of CONTROL_EVENTS) {
      socket.emit(ev, { probe: true });
    }
    expect(sent.map((c) => c.event)).toEqual([...CONTROL_EVENTS]);
  });

  it('blocks interactive roll/combat/rest actions while offline instead of queuing burst replays', () => {
    const onBlockedOffline = vi.fn();
    const { socket, sent } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket, { onBlockedOffline });

    for (const ev of ['combat:attack', 'ability:roll', 'damage:apply', 'rest:party', 'trap:disarm']) {
      expect(BLOCK_WHEN_OFFLINE_EVENTS.has(ev)).toBe(true);
      socket.flags = { timeout: 3000 };
      socket.emit(ev, { probe: true });
      expect(socket.flags).toEqual({});
    }

    const onFlushed = vi.fn();
    const onDropped = vi.fn();
    expect(gate.emitWithCallbacks('combat:attack', [{}], { onFlushed, onDropped })).toBe(false);
    expect(onDropped).toHaveBeenCalledTimes(1);
    expect(onFlushed).not.toHaveBeenCalled();
    expect(onBlockedOffline).toHaveBeenCalledTimes(6);
    expect(gate.pendingCount()).toBe(0);

    // Connecting and finishing join does NOT replay blocked offline actions
    socket.connected = true;
    gate.markJoinedAndFlush();
    expect(sent).toHaveLength(0);
  });

  it('runs onFlushed immediately when joined and defers it until flush for queued edits', () => {
    const { socket, sent } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);

    const flushedOffline = vi.fn();
    const droppedOffline = vi.fn();
    expect(
      gate.emitWithCallbacks('fog:paint', [{ mapId: 'm1' }], {
        onFlushed: flushedOffline,
        onDropped: droppedOffline,
      }),
    ).toBe(true);
    expect(flushedOffline).not.toHaveBeenCalled();

    socket.connected = true;
    gate.markJoinedAndFlush();
    expect(flushedOffline).toHaveBeenCalledTimes(1);
    expect(droppedOffline).not.toHaveBeenCalled();

    const flushedLive = vi.fn();
    expect(
      gate.emitWithCallbacks('combat:attack', [{ targetTokenId: 't2' }], {
        onFlushed: flushedLive,
      }),
    ).toBe(true);
    expect(flushedLive).toHaveBeenCalledTimes(1);
    expect(sent.map((c) => c.event)).toEqual(['fog:paint', 'combat:attack']);
  });

  it('runs attached optimistic rollbacks + onDropped on discard(true) and queue overflow', () => {
    const onOverflow = vi.fn();
    const { socket } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket, { maxPending: 2, onOverflow });

    const rollback1 = vi.fn();
    const dropped1 = vi.fn();
    const flushed1 = vi.fn();
    gate.attachPendingRollback(rollback1);
    expect(
      gate.emitWithCallbacks('condition:set', [{}], {
        onFlushed: flushed1,
        onDropped: dropped1,
      }),
    ).toBe(true);

    // Second slot fills capacity
    expect(gate.emitWithCallbacks('map:setDoor', [{}], {})).toBe(true);
    expect(gate.pendingCount()).toBe(2);

    // Third emit overflows: runs its own rollback + onDropped immediately, keeps existing 2
    const rollbackOverflow = vi.fn();
    const droppedOverflow = vi.fn();
    const flushedOverflow = vi.fn();
    gate.attachPendingRollback(rollbackOverflow);
    expect(
      gate.emitWithCallbacks('annotation:add', [{}], {
        onFlushed: flushedOverflow,
        onDropped: droppedOverflow,
      }),
    ).toBe(false);
    expect(onOverflow).toHaveBeenCalledTimes(1);
    expect(rollbackOverflow).toHaveBeenCalledTimes(1);
    expect(droppedOverflow).toHaveBeenCalledTimes(1);
    expect(flushedOverflow).not.toHaveBeenCalled();

    // Rejecting join via discard(true) rolls back the queued optimistic mutations
    gate.discard(true);
    expect(gate.pendingCount()).toBe(0);
    expect(rollback1).toHaveBeenCalledTimes(1);
    expect(dropped1).toHaveBeenCalledTimes(1);
    expect(flushed1).not.toHaveBeenCalled();
  });

  it('skips rollbacks on discard(false) when intentionally leaving a session', () => {
    const { socket } = makeMockSocket(false);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);

    const rollback = vi.fn();
    const dropped = vi.fn();
    gate.attachPendingRollback(rollback);
    gate.emitWithCallbacks('condition:set', [{}], { onDropped: dropped });

    gate.discard(false);
    expect(gate.pendingCount()).toBe(0);
    expect(rollback).not.toHaveBeenCalled();
    expect(dropped).not.toHaveBeenCalled();
  });

  it('re-arms the gate across disconnect/reconnect cycles', () => {
    const { socket, sent } = makeMockSocket(true);
    const gate = installPostJoinEmitGate(socket as unknown as Socket);
    gate.markJoinedAndFlush();
    expect(gate.isJoined()).toBe(true);

    // Drop connection
    socket.connected = false;
    gate.markDisconnected();
    expect(gate.isJoined()).toBe(false);

    // Queued non-burst edit waits until new join ack
    socket.emit('token:move', { tokenId: 't1', x: 50, y: 50 });
    expect(gate.pendingCount()).toBe(1);
    expect(sent).toHaveLength(0);

    // Transport up, join goes before queued move
    socket.connected = true;
    socket.emit('join', { sessionCode: 'ABCD' });
    expect(sent.map((c) => c.event)).toEqual(['join']);

    gate.markJoinedAndFlush();
    expect(sent.map((c) => c.event)).toEqual(['join', 'token:move']);
  });
});
