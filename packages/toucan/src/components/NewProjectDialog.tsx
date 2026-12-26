import { FolderPlus, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';

interface NewProjectDialogProps {
  existingNames: string[];
  onCreate: (name: string, branch: string, path?: string) => void;
  onClose: () => void;
  live?: boolean;
}

function basename(value: string): string {
  const clean = value.trim().replace(/[\\/]+$/, '');
  const segments = clean.split(/[\\/]/);
  return segments[segments.length - 1] || '';
}

export function NewProjectDialog({
  existingNames,
  onCreate,
  onClose,
  live = false,
}: NewProjectDialogProps) {
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('main');
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanPath = path.trim();
    const cleanName = name.trim() || (live ? basename(cleanPath) : '');
    const cleanBranch = branch.trim() || 'main';
    if (live && !cleanPath) {
      setError('Enter the project folder path.');
      return;
    }
    if (!cleanName) {
      setError('Enter a project name.');
      nameRef.current?.focus();
      return;
    }
    const taken = existingNames.some(
      (existing) => existing.toLowerCase() === cleanName.toLowerCase(),
    );
    if (taken) {
      setError(`A project named “${cleanName}” already exists.`);
      nameRef.current?.focus();
      return;
    }
    onCreate(cleanName, cleanBranch, live ? cleanPath : undefined);
  };

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add project"
        onSubmit={handleSubmit}
      >
        <header className="dialog__head">
          <h2>
            <FolderPlus size={17} strokeWidth={1.9} />
            Add project
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close add project"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </header>

        <div className="dialog__body">
          <p className="dialog__desc">
            {live
              ? 'Add a local folder as a client project. Toucan registers the folder through the OpenChamber gateway and runs normal sessions in it.'
              : 'Projects collect finished chats under Projects in the sidebar. New chats can pick a project from the Code home screen.'}
          </p>

          {live && (
            <div className="field">
              <label htmlFor="project-path">Folder path</label>
              <input
                id="project-path"
                className="text-input"
                value={path}
                onChange={(event) => {
                  const next = event.target.value;
                  setPath(next);
                  if (error) setError(null);
                  if (!name.trim() || name.trim() === basename(path)) {
                    setName(basename(next));
                  }
                }}
                placeholder="C:\path\to\project"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="project-name">Name</label>
            <input
              ref={nameRef}
              id="project-name"
              className="text-input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="my-project"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="field">
            <label htmlFor="project-branch">Default branch</label>
            <input
              id="project-branch"
              className="text-input"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              placeholder="main"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {error && (
            <p className="field__error" role="alert">
              {error}
            </p>
          )}

          <p className="dialog__note">
            {live
              ? 'Local folder · saved in Toucan and registered with OpenCode'
              : 'Demo project · kept for this prototype session'}
          </p>
        </div>

        <footer className="dialog__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary">
            Add project
          </button>
        </footer>
      </form>
    </div>
  );
}
