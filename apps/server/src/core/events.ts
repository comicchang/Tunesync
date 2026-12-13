import { EventEmitter } from 'node:events';
import type { SyncProgressEvent } from '@tunesync/shared';
import { getCurrentUserId } from './user-context.js';

interface ScopedEventEnvelope {
  userId: string;
  event: SyncProgressEvent;
}

class SyncEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit(event: SyncProgressEvent, userId = getCurrentUserId()): void {
    const envelope: ScopedEventEnvelope = { userId, event };
    this.emitter.emit('progress', envelope);
  }

  subscribe(
    listener: (event: SyncProgressEvent) => void,
    filterUserId?: string,
  ): () => void {
    const handler = (envelope: ScopedEventEnvelope) => {
      if (filterUserId && envelope.userId !== filterUserId) {
        return;
      }
      listener(envelope.event);
    };
    this.emitter.on('progress', handler);
    return () => {
      this.emitter.off('progress', handler);
    };
  }
}

export const syncEventBus = new SyncEventBus();
