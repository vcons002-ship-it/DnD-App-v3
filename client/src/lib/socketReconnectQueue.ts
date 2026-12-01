import type { Socket } from 'socket.io-client';

export const CONTROL_EVENTS: ReadonlySet<string> = new Set(['join', 'state:resync']);

export const EPHEMERAL_EVENTS: ReadonlySet<string> = new Set([
  'token:drag',
  'cursor:move',
  'cursor:hide',
  'chat:typing',
  'spell:areaPreview',
  'dice:ready',
  'dice:skip',
  'dice:rerollChoice',
  'dice:confirmHidden',
  'client:rendering',
]);

/** Interactive rolls/combat/rest/interaction emits that must NOT burst-replay on reconnect. */
export const BLOCK_WHEN_OFFLINE_EVENTS: ReadonlySet<string> = new Set([
  'combat:attack',
  'combat:damage',
  'combat:hitFeature',
  'combat:moveMark',
  'combat:orbLeap',
  'combat:triggeredSpell',
  'combat:riposte',
  'combat:maneuver',
  'combat:smite',
  'combat:save',
  'ability:roll',
  'spell:repeat',
  'spell:dropHeatedItem',
  'spell:wake',
  'summon:cast',
  'haste:action',
  'save:resolve',
  'dice:roll',
  'skill:roll',
  'save:roll',
  'check:roll',
  'death:roll',
  'damage:apply',
  'tokens:damage',
  'tempHp:set',
  'item:use',
  'rest:party',
  'rest:character',
  'hitDice:spend',
  'loot:take',
  'trap:disarm',
  'object:interact',
  'session:undo',
  'ai:fillCharacter',
  'ai:createCharacter',
  'ai:fillCreature',
  'assistant:ask',
  'assistant:recap',
  'creature:speak',
]);

export const MAX_PENDING_EMITS = 64;

type QueuedEmit = {
  event: string;
  args: unknown[];
  onFlushed?: () => void;
  onDropped?: () => void;
};

type InternalSocketFields = {
  flags?: Record<string, unknown>;
  sendBuffer?: unknown[];
};

export type PostJoinEmitGate = {
  isJoined: () => boolean;
  pendingCount: () => number;
  clearTransportBuffer: () => void;
  markDisconnected: () => void;
  emitRaw: (event: string, ...args: unknown[]) => void;
  markJoinedAndFlush: () => void;
  discard: (runRollbacks: boolean) => void;
  attachPendingRollback: (fn: () => void) => void;
  emitWithCallbacks: (
    event: string,
    args: unknown[],
    callbacks: { onFlushed?: () => void; onDropped?: () => void },
  ) => boolean;
};

function runCallbacks(fns: Array<(() => void) | undefined>) {
  for (const fn of fns) {
    if (!fn) continue;
    try {
      fn();
    } catch {
      /* keep draining remaining rollbacks */
    }
  }
}

/**
 * Intercepts Socket.IO emits so non-control actions never flush before the
 * session `'join'` ack arrives on (re)connect, drops stale ephemeral frames
 * while disconnected, and tracks rollback callbacks for optimistic UI state.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function installPostJoinEmitGate(
  socket: Socket<any, any>,
  options?: { maxPending?: number; onOverflow?: () => void; onBlockedOffline?: (event: string) => void },
): PostJoinEmitGate {
  const maxPending = options?.maxPending ?? MAX_PENDING_EMITS;
  const rawEmit = socket.emit.bind(socket) as (event: string, ...args: unknown[]) => Socket<any, any>;
  const internal = socket as unknown as InternalSocketFields;

  let joined = false;
  const pendingEmits: QueuedEmit[] = [];
  const unattachedRollbacks: Array<() => void> = [];

  const clearSocketFlags = () => {
    if (internal.flags && typeof internal.flags === 'object') {
      internal.flags = {};
    }
  };

  const combineWithPendingRollbacks = (extra?: () => void): (() => void) | undefined => {
    const attached = unattachedRollbacks.splice(0);
    if (!attached.length) return extra;
    return () => {
      runCallbacks([...attached, extra]);
    };
  };

  const enqueueOrDrop = (
    event: string,
    args: unknown[],
    callbacks?: { onFlushed?: () => void; onDropped?: () => void },
  ): boolean => {
    clearSocketFlags();
    const onDropped = combineWithPendingRollbacks(callbacks?.onDropped);
    if (pendingEmits.length >= maxPending) {
      runCallbacks([onDropped]);
      options?.onOverflow?.();
      return false;
    }
    pendingEmits.push({
      event,
      args,
      onFlushed: callbacks?.onFlushed,
      onDropped,
    });
    return true;
  };

  socket.emit = ((event: string, ...args: unknown[]) => {
    if (CONTROL_EVENTS.has(event)) {
      return rawEmit(event, ...args);
    }
    if (socket.connected && joined) {
      unattachedRollbacks.length = 0;
      return rawEmit(event, ...args);
    }
    if (EPHEMERAL_EVENTS.has(event)) {
      clearSocketFlags();
      return socket;
    }
    if (BLOCK_WHEN_OFFLINE_EVENTS.has(event)) {
      clearSocketFlags();
      runCallbacks(unattachedRollbacks.splice(0));
      options?.onBlockedOffline?.(event);
      return socket;
    }
    enqueueOrDrop(event, args);
    return socket;
  }) as Socket<any, any>['emit'];

  return {
    isJoined: () => joined,
    pendingCount: () => pendingEmits.length,
    clearTransportBuffer() {
      if (Array.isArray(internal.sendBuffer)) {
        internal.sendBuffer.length = 0;
      }
    },
    markDisconnected() {
      joined = false;
    },
    emitRaw(event: string, ...args: unknown[]) {
      rawEmit(event, ...args);
    },
    markJoinedAndFlush() {
      joined = true;
      unattachedRollbacks.length = 0;
      const queued = pendingEmits.splice(0);
      for (let i = 0; i < queued.length; i++) {
        if (!socket.connected || !joined) {
          pendingEmits.unshift(...queued.slice(i));
          return;
        }
        const item = queued[i];
        rawEmit(item.event, ...item.args);
        item.onFlushed?.();
      }
    },
    discard(runRollbacks: boolean) {
      joined = false;
      const queued = pendingEmits.splice(0);
      const loose = unattachedRollbacks.splice(0);
      if (runRollbacks) {
        runCallbacks([...queued.map((item) => item.onDropped), ...loose]);
      }
    },
    attachPendingRollback(fn: () => void) {
      unattachedRollbacks.push(fn);
    },
    emitWithCallbacks(event: string, args: unknown[], callbacks) {
      if (socket.connected && joined) {
        unattachedRollbacks.length = 0;
        rawEmit(event, ...args);
        callbacks.onFlushed?.();
        return true;
      }
      if (EPHEMERAL_EVENTS.has(event)) {
        clearSocketFlags();
        return false;
      }
      if (BLOCK_WHEN_OFFLINE_EVENTS.has(event)) {
        clearSocketFlags();
        runCallbacks([...unattachedRollbacks.splice(0), callbacks.onDropped]);
        options?.onBlockedOffline?.(event);
        return false;
      }
      return enqueueOrDrop(event, args, callbacks);
    },
  };
}
