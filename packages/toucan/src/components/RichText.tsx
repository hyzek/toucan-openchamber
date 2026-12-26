import { Fragment, type ReactNode } from 'react';

/**
 * Render the tiny inline markdown subset used by assistant messages (`**bold**`
 * and `` `code` ``). An unclosed delimiter at the end of a streaming chunk is
 * still rendered as formatting instead of flashing raw markdown markers.
 */
export function renderRichText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < text.length) {
    if (text.startsWith('**', index)) {
      const end = text.indexOf('**', index + 2);
      const content = end === -1 ? text.slice(index + 2) : text.slice(index + 2, end);
      if (content.length > 0) {
        nodes.push(<strong key={key++}>{content}</strong>);
        index = end === -1 ? text.length : end + 2;
        continue;
      }
    }
    if (text[index] === '`') {
      const end = text.indexOf('`', index + 1);
      const content = end === -1 ? text.slice(index + 1) : text.slice(index + 1, end);
      if (content.length > 0) {
        nodes.push(
          <code key={key++} className="inline-code">
            {content}
          </code>,
        );
        index = end === -1 ? text.length : end + 1;
        continue;
      }
    }

    let next = index + 1;
    while (
      next < text.length &&
      !text.startsWith('**', next) &&
      text[next] !== '`'
    ) {
      next += 1;
    }
    nodes.push(<Fragment key={key++}>{text.slice(index, next)}</Fragment>);
    index = next;
  }

  return nodes;
}

export function RichText({ text }: { text: string }) {
  return <>{renderRichText(text)}</>;
}
