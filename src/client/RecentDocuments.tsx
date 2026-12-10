import { useEffect, useState } from 'react';
import { readRecents, RECENTS_ERROR, RECENTS_KEY, removeRecent, resetRecents } from './recents.ts';
import type { RecentDocument } from './recents.ts';

export function RecentDocuments() {
  const [documents, setDocuments] = useState<RecentDocument[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  function load() {
    try {
      setDocuments(readRecents());
      setError('');
    } catch (error) {
      console.error('recent_documents_failed', error);
      setError(RECENTS_ERROR);
    }
  }
  useEffect(() => {
    load();
    const changed = (event: StorageEvent) => {
      if (event.key === RECENTS_KEY || event.key === null) load();
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  function remove(id: string) {
    try { removeRecent(id); load(); }
    catch (error) {
      console.error('recent_documents_failed', error);
      setError(RECENTS_ERROR);
    }
  }
  function reset() {
    try { resetRecents(); load(); }
    catch (error) {
      console.error('recent_documents_failed', error);
      setError('This browser is blocking recent-document storage. Keep your document links instead.');
    }
  }
  const filtered = documents.filter((document) => document.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="recents" aria-labelledby="recents-heading">
    <h2 id="recents-heading">Recent on this browser</h2>
    <p className="help">Up to 30 links kept on this browser profile, not a private account library.
      Titles refresh when you open a document. Removing a link does not delete the document.</p>
    {error && <div className="error" role="alert">{error}
      <button onClick={reset}>Reset recent list</button>
    </div>}
    <label className="recent-search">Search recent documents
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
    </label>
    {filtered.length ? <ul className="recent-list">{filtered.map((document) =>
      <li key={document.id}>
        <div><a href={`/d/${document.id}`}>{document.title}</a>
          <span>Last opened {new Date(document.visitedAt).toLocaleString()}</span></div>
        <button aria-label={`Remove ${document.title} from recents`} onClick={() => remove(document.id)}>Remove from recents</button>
      </li>)}</ul> : <p className="help">{query.trim() ? 'No matching recent documents.' : 'Documents you open will appear here.'}</p>}
  </section>;
}
