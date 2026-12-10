import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as decoding from 'lib0/decoding';
import { clientMessage, decode, documentId, encode, presenceState } from '../shared/protocol.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { AppError } from './store.ts';
import type { DocumentStore } from './store.ts';

interface Peer {
  socket: WebSocket;
  clientId: number;
  alive: boolean;
}
interface Room {
  doc: Y.Doc;
  awareness: Awareness;
  peers: Set<Peer>;
}

function send(socket: WebSocket, message: ServerMessage) {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 2 * 1024 * 1024) {
    socket.close(1013, 'Slow connection. Reconnect to synchronize.');
    return;
  }
  socket.send(JSON.stringify(message));
}

function validateAwareness(update: Uint8Array, clientId: number) {
  const decoder = decoding.createDecoder(update);
  if (decoding.readVarUint(decoder) !== 1 || decoding.readVarUint(decoder) !== clientId) {
    throw new AppError(400, 'Presence identity does not match this connection.');
  }
  decoding.readVarUint(decoder);
  presenceState.parse(JSON.parse(decoding.readVarString(decoder)));
  if (decoding.hasContent(decoder)) throw new AppError(400, 'Unexpected presence data.');
}

export function attachCollaboration(server: Server, store: DocumentStore) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1500 * 1024, perMessageDeflate: false });
  const rooms = new Map<string, Room>();

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const id = documentId.parse(url.searchParams.get('document'));
      const clientId = Number(url.searchParams.get('client'));
      if (url.pathname !== '/ws' || !url.searchParams.has('client') ||
        !Number.isSafeInteger(clientId) || clientId < 0) throw new AppError(400, 'Invalid connection.');
      if (request.headers.origin && new URL(request.headers.origin).host !== request.headers.host) {
        throw new AppError(403, 'Cross-origin connection rejected.');
      }
      if (wss.clients.size >= 50) throw new AppError(503, 'Demo connection limit reached.');
      const snapshot = store.get(id);
      const room = rooms.get(id);
      if (room && (room.peers.size >= 10 || [...room.peers].some((peer) => peer.clientId === clientId))) {
        throw new AppError(409, 'Room full or duplicate client identity.');
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        let activeRoom = rooms.get(id);
        if (!activeRoom) {
          const doc = new Y.Doc();
          const awareness = new Awareness(doc);
          awareness.setLocalState(null);
          activeRoom = { doc, awareness, peers: new Set() };
          rooms.set(id, activeRoom);
        }
        const peer: Peer = { socket: ws, clientId, alive: true };
        activeRoom.peers.add(peer);
        send(ws, { type: 'sync', state: encode(snapshot.state) });
        send(ws, { type: 'awareness', update: encode(encodeAwarenessUpdate(
          activeRoom.awareness, [...activeRoom.awareness.getStates().keys()],
        )) });
        let count = 0;
        let windowStart = Date.now();
        ws.on('pong', () => { peer.alive = true; });
        ws.on('error', (error) => console.error('websocket_failed', error.message));
        ws.on('message', (raw, isBinary) => {
          try {
            if (Date.now() - windowStart >= 1000) { count = 0; windowStart = Date.now(); }
            if (++count > 120) throw new AppError(429, 'Too many updates. Pause typing and reconnect.');
            if (isBinary) throw new AppError(400, 'Expected a JSON protocol message.');
            const message = clientMessage.parse(JSON.parse(raw.toString()));
            if (message.type === 'update') {
              store.merge(id, decode(message.update));
              for (const other of activeRoom.peers) {
                if (other !== peer) send(other.socket, { type: 'update', update: message.update });
              }
              send(ws, { type: 'ack', seq: message.seq });
            } else {
              const update = decode(message.update);
              validateAwareness(update, clientId);
              applyAwarenessUpdate(activeRoom.awareness, update, ws);
              for (const other of activeRoom.peers) {
                if (other !== peer) send(other.socket, { type: 'awareness', update: message.update });
              }
            }
          } catch (error) {
            console.error('collaboration_write_failed', error);
            send(ws, {
              type: 'error',
              message: error instanceof AppError ? error.message : 'Server could not accept changes. Keep this tab open.',
              retryable: !(error instanceof AppError) || error.status >= 500,
            });
            ws.close(1011, 'Update not accepted');
          }
        });
        ws.on('close', () => {
          activeRoom.peers.delete(peer);
          const wasPresent = activeRoom.awareness.getStates().has(clientId);
          removeAwarenessStates(activeRoom.awareness, [clientId], null);
          if (activeRoom.peers.size === 0) {
            activeRoom.awareness.destroy();
            activeRoom.doc.destroy();
            rooms.delete(id);
          } else if (wasPresent) {
            const update = encode(encodeAwarenessUpdate(activeRoom.awareness, [clientId]));
            for (const other of activeRoom.peers) send(other.socket, { type: 'awareness', update });
          }
        });
      });
    } catch (error) {
      console.error('websocket_rejected', error instanceof Error ? error.message : error);
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
    }
  });
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) for (const peer of room.peers) {
      if (!peer.alive) peer.socket.terminate();
      else { peer.alive = false; peer.socket.ping(); }
    }
  }, 15_000);
  heartbeat.unref();
  return () => {
    clearInterval(heartbeat);
    for (const socket of wss.clients) socket.terminate();
    wss.close();
  };
}
