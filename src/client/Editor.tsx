import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { decode, encode } from '../shared/protocol.ts';
import { request } from './api.ts';

export function Editor({ id, initialState }: { id: string; initialState: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Saved to server');
  const [characters, setCharacters] = useState(0);
  useEffect(() => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, decode(initialState));
    const text = doc.getText('content');
    const onUpdate = () => {
      setCharacters(text.length);
      setStatus('Pending changes');
      void request(`/api/documents/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ update: encode(Y.encodeStateAsUpdate(doc)) }),
      }).then(() => setStatus('Saved to server'), (error: Error) => setStatus(error.message));
    };
    doc.on('update', onUpdate);
    setCharacters(text.length);
    const view = new EditorView({
      parent: container.current!,
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          lineNumbers(), EditorView.lineWrapping,
          keymap.of([...yUndoManagerKeymap, ...defaultKeymap]),
          yCollab(text, null),
          EditorView.contentAttributes.of({ 'aria-label': 'Document content', spellcheck: 'true' }),
        ],
      }),
    });
    return () => { view.destroy(); doc.destroy(); };
  }, [id, initialState]);
  return <>
    <div className="document-toolbar"><span role="status">{status}</span><span>{characters.toLocaleString()} characters</span></div>
    <div className="editor" ref={container} />
  </>;
}
