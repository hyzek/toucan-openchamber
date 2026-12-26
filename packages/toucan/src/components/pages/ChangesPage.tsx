import { ArrowLeft, FilePlus2, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DemoSession } from '../../types';
import { DiffView } from '../DiffView';
import { ScrollOverlay } from '../OverlayScroll';

interface ChangesPageProps {
  session: DemoSession;
  selectedFileId?: string | null;
  onBack: () => void;
  live?: boolean;
}

function splitPath(path: string): { dir: string; name: string } {
  const index = path.lastIndexOf('/');
  if (index < 0) return { dir: '', name: path };
  return { dir: path.slice(0, index), name: path.slice(index + 1) };
}

export function ChangesPage({ session, selectedFileId, onBack, live = false }: ChangesPageProps) {
  const files = session.changes.files;
  const firstId = files[0]?.id ?? '';
  const pageRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState(firstId);

  useEffect(() => {
    setSelectedId(firstId);
  }, [firstId]);

  useEffect(() => {
    if (selectedFileId && files.some((file) => file.id === selectedFileId)) {
      setSelectedId(selectedFileId);
    }
  }, [files, selectedFileId]);

  const selected = files.find((file) => file.id === selectedId) ?? files[0];
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);

  return (
    <>
      <div ref={pageRef} className="page page--wide changes-page">
      <button type="button" className="back-link" onClick={onBack}>
        <ArrowLeft size={14} strokeWidth={1.9} />
        Back to session
      </button>

      <header className="page-head">
        <div>
          <h1>Changes</h1>
          <p>
            {session.title} <span className="dot-sep">·</span> {session.branch}{' '}
            <span className="dot-sep">·</span> {files.length} files{' '}
            <span className="diff-add">+{additions}</span>{' '}
            <span className="diff-del">−{deletions}</span>
          </p>
        </div>
      </header>

      {files.length === 0 || !selected ? (
        <div className="empty-state">
          <strong>No changes in this session</strong>
          <p>Edits made by the agent will collect here as reviewable files and diffs.</p>
        </div>
      ) : (
        <div className="changes-layout">
          <aside className="file-nav" aria-label="Changed files">
            <div className="file-nav__label">Files</div>
            {files.map((file) => {
              const { dir, name } = splitPath(file.path);
              const active = file.id === selected.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  className={`file-nav__item ${active ? 'is-active' : ''}`}
                  onClick={() => setSelectedId(file.id)}
                  aria-pressed={active}
                  title={file.path}
                >
                  {file.change === 'added' ? (
                    <FilePlus2 size={15} strokeWidth={1.8} />
                  ) : (
                    <FileText size={15} strokeWidth={1.8} />
                  )}
                  <span className="file-nav__text">
                    <span className="file-nav__name">{name}</span>
                    {dir && <span className="file-nav__dir">{dir}</span>}
                  </span>
                  <span className="diff-pair">
                    <span className="diff-add">+{file.additions}</span>
                    <span className="diff-del">−{file.deletions}</span>
                  </span>
                </button>
              );
            })}
          </aside>

          <section className="diff-panel" aria-label={`Diff for ${selected.path}`}>
            <div className="diff-panel__head">
              <span className="diff-panel__path">{selected.path}</span>
              <span className={`change-pill change-pill--${selected.change}`}>
                {selected.change}
              </span>
            </div>
            <DiffView file={selected} />
            <div className="diff-panel__foot">
              {live ? 'OpenCode session diff' : 'Sample hunk'} · {selected.additions}{' '}
              additions, {selected.deletions} deletions{live ? '' : ' · demo diff'}
            </div>
          </section>
        </div>
      )}
      </div>
      <ScrollOverlay targetRef={pageRef} />
    </>
  );
}
