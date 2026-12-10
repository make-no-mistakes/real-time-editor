import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { decode, encode, presenceState, serverMessage } from '../shared/protocol.ts';

export interface SyncStatus {
  phase: 'connecting' | 'syncing' | 'saved' | 'pending' | 'offline' | 'error';
  pending: number;
  error: string;
}

export class CollaborationProvider {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  private socket: WebSocket | undefined;
  private seq = 0;
  private acknowledged = 0;
  private ready = false;
  private handshakePending = true;
  private destroyed = false;
  private url: URL;
  private onStatus: (status: SyncStatus) => void;
  private onPresence: (names: string[]) => void;
  private error = '';
  private online = true;
  private retryAllowed = true;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private handshakeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: {
    id: string; initialState: string; baseUrl: string; name: string;
    onStatus: (status: SyncStatus) => void; onPresence: (names: string[]) => void;
  }) {
    Y.applyUpdate(this.doc, decode(options.initialState));
    this.onStatus = options.onStatus;
    this.onPresence = options.onPresence;
    this.url = new URL('/ws', options.baseUrl);
    this.url.protocol = this.url.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url.searchParams.set('document', options.id);
    this.url.searchParams.set('client', String(this.doc.clientID));
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      this.seq++;
      this.sendUpdate(update);
      this.emitStatus();
    });
    this.awareness.on('update', (_changes: unknown, origin: unknown) => {
      if (origin !== this && this.ready) this.sendAwareness();
    });
    this.awareness.on('change', () => {
      const names: string[] = [];
      for (const state of this.awareness.getStates().values()) {
        const parsed = presenceState.safeParse(state);
        if (parsed.success && parsed.data) names.push(parsed.data.user.name);
      }
      this.onPresence(names);
    });
    this.setName(options.name);
    this.connect();
  }

  get pending(): number { return this.seq - this.acknowledged; }

  setName(name: string) {
    this.awareness.setLocalStateField('user', {
      name: name.trim().slice(0, 32) || 'Guest',
      color: 'var(--cp-accent)',
      colorLight: 'var(--cp-highlight)',
    });
  }

  setOnline(online: boolean) {
    this.online = online;
    if (!online) {
      clearTimeout(this.retryTimer);
      this.resetConnection();
      this.emitStatus();
    } else if (!this.socket) {
      this.connect();
    }
  }

  retry() {
    if (this.destroyed || !this.online) return;
    clearTimeout(this.retryTimer);
    this.retryAllowed = true;
    this.resetConnection();
    this.connect();
  }

  private resetConnection() {
    clearTimeout(this.handshakeTimer);
    const socket = this.socket;
    this.socket = undefined;
    this.ready = false;
    this.handshakePending = true;
    socket?.close();
    const remoteIds = [...this.awareness.meta.keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, remoteIds, this);
    // A reconnect snapshot can carry an unchanged clock for an online peer.
    for (const id of remoteIds) this.awareness.meta.delete(id);
  }

  private emitStatus() {
    if (this.destroyed) return;
    this.onStatus({
      phase: this.error ? 'error' : !this.ready ?
        this.socket?.readyState === WebSocket.CONNECTING ? 'connecting' : 'offline' :
        this.handshakePending ? 'syncing' : this.pending ? 'pending' : 'saved',
      pending: this.pending,
      error: this.error,
    });
  }

  private sendUpdate(update: Uint8Array) {
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'update', seq: this.seq, update: encode(update) }));
    }
  }

  private sendAwareness() {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({
        type: 'awareness',
        update: encode(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])),
      }));
    }
  }

  private connect() {
    if (this.destroyed || !this.online) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    this.handshakeTimer = setTimeout(() => {
      if (this.socket === socket) socket.close();
    }, 10_000);
    this.emitStatus();
    socket.onmessage = (event: MessageEvent) => {
      if (this.destroyed || this.socket !== socket) return;
      try {
        const message = serverMessage.parse(JSON.parse(String(event.data)));
        switch (message.type) {
          case 'sync':
            Y.applyUpdate(this.doc, decode(message.state), this);
            this.ready = true;
            this.sendUpdate(Y.encodeStateAsUpdate(this.doc));
            this.awareness.setLocalState(this.awareness.getLocalState());
            break;
          case 'update': Y.applyUpdate(this.doc, decode(message.update), this); break;
          case 'ack':
            if (message.seq > this.seq) throw new Error('Invalid save acknowledgement.');
            this.acknowledged = Math.max(this.acknowledged, message.seq);
            this.handshakePending = false;
            clearTimeout(this.handshakeTimer);
            this.retryCount = 0;
            this.error = '';
            break;
          case 'awareness': applyAwarenessUpdate(this.awareness, decode(message.update), this); break;
          case 'error':
            this.error = message.message;
            this.retryAllowed = message.retryable;
            socket.close();
            break;
        }
        this.emitStatus();
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'Invalid synchronization response.';
        this.retryAllowed = false;
        this.emitStatus();
        socket.close();
      }
    };
    socket.onerror = () => {
      if (this.destroyed || this.socket !== socket) return;
      this.ready = false;
      this.emitStatus();
    };
    socket.onclose = () => {
      if (this.destroyed || this.socket !== socket) return;
      this.resetConnection();
      this.emitStatus();
      if (this.online && this.retryAllowed) {
        const delay = Math.min(10_000, 250 * 2 ** Math.min(this.retryCount++, 6)) + Math.random() * 250;
        this.retryTimer = setTimeout(() => this.connect(), delay);
      }
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.handshakeTimer);
    this.awareness.setLocalState(null);
    this.socket?.close();
    this.awareness.destroy();
    this.doc.destroy();
  }
}
