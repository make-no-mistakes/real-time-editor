import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { CollaborationProvider } from './provider.ts';
import type { SyncStatus } from './provider.ts';
import { DEFAULT_TITLE, getDocumentTitle, MAX_TITLE_LENGTH, titleSchema } from '../shared/document.ts';
import { rememberDocument, RECENTS_ERROR, resetRecents } from './recents.ts';
import { downloadText } from './text-files.ts';

export function Editor({ id, initialState }: { id: string; initialState: string }) {
  const container = useRef<HTMLDivElement>(null);
  const provider = useRef<CollaborationProvider | null>(null);
  const editorView = useRef<EditorView | null>(null);
  const undoManager = useRef<Y.UndoManager | null>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [status, setStatus] = useState<SyncStatus>({ phase: 'connecting', pending: 0, error: '' });
  const [characters, setCharacters] = useState(0);
  const [name, setName] = useState(() => `Guest ${Math.floor(Math.random() * 9000) + 1000}`);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleError, setTitleError] = useState('');
  const [recentError, setRecentError] = useState('');
  const [fileError, setFileError] = useState('');
  useEffect(() => { document.title = `${title} - Shared Draft`; }, [title]);
  useEffect(() => {
    const connection = new CollaborationProvider({
      id, initialState, name, baseUrl: window.location.origin,
      onStatus: setStatus, onPresence: setCollaborators,
    });
    provider.current = connection;
    const updateTitle = () => {
      const currentTitle = getDocumentTitle(connection.doc);
      setTitle(currentTitle);
      try {
        rememberDocument({ id, title: currentTitle, visitedAt: Date.now() });
        setRecentError('');
      } catch (error) {
        console.error('recent_documents_failed', error);
        setRecentError(RECENTS_ERROR);
      }
    };
    connection.doc.getMap('metadata').observe(updateTitle);
    updateTitle();
    const online = () => connection.setOnline(navigator.onLine);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (connection.pending > 0) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    window.addEventListener('beforeunload', beforeUnload);
    if (!navigator.onLine) online();
    const text = connection.doc.getText('content');
    const manager = new Y.UndoManager(text, { trackedOrigins: new Set() });
    undoManager.current = manager;
    const updateHistory = () => setHistory({ undo: manager.canUndo(), redo: manager.canRedo() });
    for (const event of ['stack-item-added', 'stack-item-popped', 'stack-cleared', 'stack-item-updated'] as const) {
      manager.on(event, updateHistory);
    }
    connection.doc.on('update', () => setCharacters(text.length));
    setCharacters(text.length);
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          lineNumbers(), EditorView.lineWrapping,
          search({ top: true }),
          keymap.of([...yUndoManagerKeymap,
            { key: 'Mod-f', run: (view) => { manager.stopCapturing(); return openSearchPanel(view); } },
            ...searchKeymap, ...defaultKeymap]),
          yCollab(text, connection.awareness, { undoManager: manager }),
          EditorView.contentAttributes.of({ 'aria-label': 'Document content', spellcheck: 'true' }),
        ],
      }),
    });
    editorView.current = view;
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
      window.removeEventListener('beforeunload', beforeUnload);
      view.destroy(); manager.destroy(); connection.destroy();
      provider.current = null; editorView.current = null; undoManager.current = null;
    };
  }, [id, initialState]);
  const statusText = {
    connecting: 'Connecting...', syncing: 'Synchronizing...',
    saved: 'Saved to server', pending: `${status.pending} pending changes`,
    offline: `Offline / reconnecting - ${status.pending} pending changes`, error: 'Changes not saved',
  }[status.phase];
  function rename(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = titleSchema.safeParse(titleDraft);
    if (!result.success || !provider.current) {
      setTitleError('Enter a title of 1-120 characters without control characters.');
      return;
    }
    provider.current.doc.getMap('metadata').set('title', result.data);
    setTitleError('');
    setRenaming(false);
  }
  return <>
    <div className="workspace-heading">
      <div className="eyebrow">SHARED DOCUMENT</div>
      <div className="title-row"><h1>{title}</h1>
        <button onClick={() => { setTitleDraft(title); setTitleError(''); setRenaming(true); }}>Rename</button>
      </div>
      {renaming && <form className="rename-form" onSubmit={rename}>
        <label>Document title <input autoFocus value={titleDraft} maxLength={MAX_TITLE_LENGTH}
          onChange={(event) => setTitleDraft(event.target.value)} /></label>
        <button type="submit">Apply title</button>
        <button type="button" onClick={() => { setRenaming(false); setTitleError(''); }}>Cancel</button>
      </form>}
      {titleError && <p className="error" role="alert">{titleError}</p>}
      {recentError && <div className="error" role="alert">{recentError}
        <button onClick={() => {
          try {
            resetRecents();
            rememberDocument({ id, title, visitedAt: Date.now() });
            setRecentError('');
          } catch (error) {
            console.error('recent_documents_failed', error);
            setRecentError('This browser is blocking recent-document storage. Keep your document link instead.');
          }
        }}>Reset recent list</button>
      </div>}
    </div>
    <div className="presence">
      <label>Your name <input aria-label="Your name" value={name} maxLength={32} onChange={(event) => {
        setName(event.target.value); provider.current?.setName(event.target.value);
      }} /></label>
      <span>{collaborators.length} connected</span>
      {collaborators.map((collaborator, index) => <span className="badge" key={index}>{collaborator}</span>)}
    </div>
    {status.error && <div role="alert" className="error">{status.error} Keep this tab open; copy your text before reloading.</div>}
    {(status.phase === 'error' || status.phase === 'offline') &&
      <p><button onClick={() => provider.current?.retry()}>Retry connection</button></p>}
    <div className="editing-tools" aria-label="Editing tools">
      <button disabled={!history.undo} title="Undo your last text edit (Ctrl/Cmd+Z)" onClick={() => {
        undoManager.current?.undo(); editorView.current?.focus();
      }}>Undo</button>
      <button disabled={!history.redo} title="Redo your text edit (Ctrl/Cmd+Shift+Z)" onClick={() => {
        undoManager.current?.redo(); editorView.current?.focus();
      }}>Redo</button>
      <button onClick={() => {
        if (editorView.current) {
          undoManager.current?.stopCapturing();
          openSearchPanel(editorView.current);
        }
      }}>Find / Replace</button>
      <button onClick={() => {
        try {
          if (!provider.current) throw new Error('Document is not ready to download.');
          downloadText(getDocumentTitle(provider.current.doc), provider.current.doc.getText('content').toString());
          setFileError('');
        } catch (error) {
          console.error('text_download_failed', error);
          setFileError('Could not start the download. Copy your text before closing this tab.');
        }
      }}>Download .txt</button>
    </div>
    <p className="help"><strong>Autosave is on.</strong> No Save button is needed.
      Wait for &quot;Saved to server&quot; before closing. Keep the share link or find it in Recent on this browser.</p>
    <p className="help">Download saves the current text to a local file, including pending edits. It does not mark them saved to the server.
      Undo/Redo affects your text edits, not collaborators' edits or title changes.</p>
    {fileError && <p className="error" role="alert">{fileError}</p>}
    <div className="document-toolbar"><span className={status.phase === 'saved' ? 'saved' : 'pending'} role="status">{statusText}</span><span>{characters.toLocaleString()} characters</span></div>
    <div className="editor" ref={container} />
  </>;
}
