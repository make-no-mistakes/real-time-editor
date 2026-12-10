import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import { CollaborationProvider } from './provider.ts';
import type { SyncStatus } from './provider.ts';

export function Editor({ id, initialState }: { id: string; initialState: string }) {
  const container = useRef<HTMLDivElement>(null);
  const provider = useRef<CollaborationProvider | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ phase: 'connecting', pending: 0, error: '' });
  const [characters, setCharacters] = useState(0);
  const [name, setName] = useState(() => `Guest ${Math.floor(Math.random() * 9000) + 1000}`);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  useEffect(() => {
    const connection = new CollaborationProvider({
      id, initialState, name, baseUrl: window.location.origin,
      onStatus: setStatus, onPresence: setCollaborators,
    });
    provider.current = connection;
    const text = connection.doc.getText('content');
    connection.doc.on('update', () => setCharacters(text.length));
    setCharacters(text.length);
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          lineNumbers(), EditorView.lineWrapping,
          keymap.of([...yUndoManagerKeymap, ...defaultKeymap]),
          yCollab(text, connection.awareness),
          EditorView.contentAttributes.of({ 'aria-label': 'Document content', spellcheck: 'true' }),
        ],
      }),
    });
    return () => { view.destroy(); connection.destroy(); provider.current = null; };
  }, [id, initialState]);
  const statusText = {
    connecting: 'Connecting...', syncing: 'Synchronizing...',
    saved: 'Saved to server', pending: `${status.pending} pending changes`,
    offline: `Offline - ${status.pending} pending changes`, error: 'Changes not saved',
  }[status.phase];
  return <>
    <div className="presence">
      <label>Your name <input aria-label="Your name" value={name} maxLength={32} onChange={(event) => {
        setName(event.target.value); provider.current?.setName(event.target.value);
      }} /></label>
      <span>{collaborators.length} connected</span>
      {collaborators.map((collaborator, index) => <span className="badge" key={index}>{collaborator}</span>)}
    </div>
    {status.error && <div role="alert" className="error">{status.error}</div>}
    <div className="document-toolbar"><span className={status.phase === 'saved' ? 'saved' : 'pending'} role="status">{statusText}</span><span>{characters.toLocaleString()} characters</span></div>
    <div className="editor" ref={container} />
  </>;
}
