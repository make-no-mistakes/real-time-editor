import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { request } from './api.ts';
import { Editor } from './Editor.tsx';
import { RecentDocuments } from './RecentDocuments.tsx';
import { readTextFile } from './text-files.ts';
import './styles.css';

function App() {
  const id = /^\/d\/([a-f0-9-]+)$/i.exec(window.location.pathname)?.[1];
  const [document, setDocument] = useState<Awaited<ReturnType<typeof request>>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (id) void request(`/api/documents/${id}`).then(setDocument, (err: Error) => setError(err.message));
  }, [id]);
  async function create() {
    setBusy(true);
    setError('');
    try {
      const result = await request('/api/documents', { method: 'POST' });
      window.location.assign(`/d/${result.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create document.');
      setBusy(false);
    }
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy the link. Copy the address from your browser instead.');
    }
  }
  async function importFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const initial = await readTextFile(file);
      const result = await request('/api/documents', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(initial),
      });
      window.location.assign(`/d/${result.id}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to import this file.');
      setBusy(false);
    }
  }
  return <main>
    <header>
      <a className="brand" href="/">Shared Draft<span>REAL-TIME TEXT WORKSPACE</span></a>
      {id && <nav className="document-actions" aria-label="Document navigation">
        <a className="button-link" href="/">Back to home</a>
        <button onClick={() => void share()}>{copied ? 'Link copied' : 'Copy share link'}</button>
      </nav>}
    </header>
    {error && <div className="error" role="alert">{error}</div>}
    {!id ? <><section className="hero">
      <div className="eyebrow">THINK TOGETHER. WRITE TOGETHER.</div>
      <h1>One document.<br />Every voice.</h1>
      <p>A focused space for shared notes, ideas, and live collaboration.<br />Create a draft and invite someone with a link.</p>
      <div className="create-actions">
        <button className="primary" disabled={busy} onClick={() => void create()}>{busy ? 'Creating...' : 'Create a document'}</button>
        <label className="file-import" aria-disabled={busy}>Import .txt
          <input type="file" accept=".txt,text/plain" disabled={busy} aria-describedby="import-help"
            onChange={(event) => void importFile(event)} />
        </label>
      </div>
      <p className="help" id="import-help">Import creates a new shared document, never replaces an existing one.
        UTF-8 text only; up to 400,000 bytes and 100,000 characters. Use sample content only.</p>
      <div className="feature-grid">
        <article><h2>Write in sync</h2><p>Concurrent edits merge using the Yjs CRDT.</p></article>
        <article><h2>Know what is saved</h2><p>Server acknowledgements distinguish pending edits from durable state.</p></article>
        <article><h2>Keep your flow</h2><p>Open tabs keep working through temporary connection loss.</p></article>
      </div>
    </section><RecentDocuments /></> : <section className="workspace">
      {document ? <Editor id={document.id} initialState={document.state} /> : !error && <p role="status">Opening document...</p>}
    </section>}
    <footer><strong>Public learning demo.</strong> Anyone with the link can edit. Use sample content only.
      <span>Offline edits stay in this tab, not on disk. Do not close or reload until saved.</span>
      <a href="https://github.com/make-no-mistakes/real-time-editor" target="_blank" rel="noreferrer">Source & design notes</a>
    </footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
