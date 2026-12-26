import { Ellipsis } from 'lucide-react';
import type { ChangedFile } from '../types';

function DiffRow({
  kind,
  no,
  text,
}: {
  kind: 'context' | 'add' | 'del';
  no?: number;
  text: string;
}) {
  return (
    <div className={`diff-row diff-row--${kind}`}>
      <span className="diff-row__no">{no ?? ''}</span>
      <code className="diff-row__code">{text.length > 0 ? text : '\u00a0'}</code>
    </div>
  );
}

/**
 * Shared unified line-number diff. Diffs never scroll inside themselves: long
 * lines wrap to the available width and the hunk grows to its full height.
 * Unchanged runs are static, non-interactive "N unchanged lines" bars.
 */
export function DiffView({ file }: { file: ChangedFile }) {
  return (
    <div className="diff-view">
      {file.lines.map((line, index) => {
        if (line.kind === 'hunk') return null;
        if (line.kind === 'gap') {
          const count = line.count ?? line.lines.length;
          return (
            <div
              key={`gap-${index}`}
              className="diff-gap"
              aria-label={`${count} unchanged ${count === 1 ? 'line' : 'lines'} hidden`}
            >
              <Ellipsis size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>
                {count} unchanged {count === 1 ? 'line' : 'lines'}
              </span>
            </div>
          );
        }
        const number =
          line.kind === 'del' ? line.oldNo : (line.newNo ?? line.oldNo);
        return (
          <DiffRow
            key={index}
            kind={line.kind}
            no={number}
            text={line.text}
          />
        );
      })}
    </div>
  );
}
