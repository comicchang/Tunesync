import { useSyncExternalStore } from 'react';
import type { SyncProgressEvent } from '@tunesync/shared';

const MAX_SSE_EVENTS = 200;

let eventsSnapshot: readonly SyncProgressEvent[] = [];
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSseEvents(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pushSseEvent(event: SyncProgressEvent): void {
  eventsSnapshot =
    eventsSnapshot.length >= MAX_SSE_EVENTS
      ? [...eventsSnapshot.slice(-(MAX_SSE_EVENTS - 1)), event]
      : [...eventsSnapshot, event];
  emitChange();
}

export function clearSseEvents(): void {
  if (eventsSnapshot.length === 0) return;
  eventsSnapshot = [];
  emitChange();
}

export function getSseEventsSnapshot(): readonly SyncProgressEvent[] {
  return eventsSnapshot;
}

export function getLatestSseEventSnapshot(): SyncProgressEvent | null {
  return eventsSnapshot.length > 0 ? eventsSnapshot[eventsSnapshot.length - 1]! : null;
}

export function getSseEventCountSnapshot(): number {
  return eventsSnapshot.length;
}

export function getLatestSseEventForRuleSnapshot(ruleId: string | null): SyncProgressEvent | null {
  if (!ruleId) return null;
  for (let i = eventsSnapshot.length - 1; i >= 0; i--) {
    const ev = eventsSnapshot[i]!;
    if (ev.ruleId === ruleId) return ev;
  }
  return null;
}

export function useSseEvents(): readonly SyncProgressEvent[] {
  return useSyncExternalStore(subscribeSseEvents, getSseEventsSnapshot, getSseEventsSnapshot);
}

export function useLatestSseEvent(): SyncProgressEvent | null {
  return useSyncExternalStore(
    subscribeSseEvents,
    getLatestSseEventSnapshot,
    getLatestSseEventSnapshot,
  );
}

export function useSseEventCount(): number {
  return useSyncExternalStore(
    subscribeSseEvents,
    getSseEventCountSnapshot,
    getSseEventCountSnapshot,
  );
}

export function useLatestSseEventForRule(ruleId: string | null): SyncProgressEvent | null {
  return useSyncExternalStore(
    subscribeSseEvents,
    () => getLatestSseEventForRuleSnapshot(ruleId),
    () => null,
  );
}
