import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

interface ThumbMetrics {
  v: { top: number; height: number; right: number; track: number } | null;
  h: { left: number; bottom: number; width: number; track: number } | null;
}

interface ScrollOverlayProps {
  targetRef: RefObject<HTMLElement | null>;
  axes?: 'y' | 'x' | 'both';
}

const EMPTY: ThumbMetrics = { v: null, h: null };

function sameMetrics(a: ThumbMetrics, b: ThumbMetrics): boolean {
  const vA = a.v;
  const vB = b.v;
  const hA = a.h;
  const hB = b.h;
  return (
    (vA === vB ||
      (vA !== null &&
        vB !== null &&
        vA.top === vB.top &&
        vA.height === vB.height &&
        vA.right === vB.right &&
        vA.track === vB.track)) &&
    (hA === hB ||
      (hA !== null &&
        hB !== null &&
        hA.left === hB.left &&
        hA.bottom === hB.bottom &&
        hA.width === hB.width &&
        hA.track === hB.track))
  );
}

function clipRect(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  let left = Math.max(0, rect.left);
  let top = Math.max(0, rect.top);
  let right = Math.min(window.innerWidth, rect.right);
  let bottom = Math.min(window.innerHeight, rect.bottom);
  let parent = node.parentElement;
  while (parent && parent !== document.documentElement) {
    const style = getComputedStyle(parent);
    const clipX = /(auto|scroll|hidden|clip)/.test(style.overflowX);
    const clipY = /(auto|scroll|hidden|clip)/.test(style.overflowY);
    if (clipX || clipY) {
      const pr = parent.getBoundingClientRect();
      if (clipX) {
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
      if (clipY) {
        top = Math.max(top, pr.top);
        bottom = Math.min(bottom, pr.bottom);
      }
    }
    parent = parent.parentElement;
  }
  return { left, top, right, bottom };
}

/**
 * Fixed-position scrollbar thumb drawn over a scroll container so scrolling
 * never changes the layout width (native scrollbars are hidden globally).
 */
export function ScrollOverlay({ targetRef, axes = 'y' }: ScrollOverlayProps) {
  const [metrics, setMetrics] = useState<ThumbMetrics>(EMPTY);
  const [dragging, setDragging] = useState<'v' | 'h' | null>(null);
  const metricsRef = useRef<ThumbMetrics>(EMPTY);
  metricsRef.current = metrics;

  useEffect(() => {
    const node = targetRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) {
        setMetrics((previous) => (sameMetrics(previous, EMPTY) ? previous : EMPTY));
        return;
      }
      const clip = clipRect(node);
      const clipW = Math.max(0, clip.right - clip.left);
      const clipH = Math.max(0, clip.bottom - clip.top);
      let next: ThumbMetrics = EMPTY;

      if (axes !== 'x' && clipH > 24 && node.scrollHeight > node.clientHeight + 1) {
        const track = clipH - 4;
        const height = Math.min(
          track,
          Math.max(24, Math.round((node.clientHeight / node.scrollHeight) * track)),
        );
        const maxScroll = node.scrollHeight - node.clientHeight;
        const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, node.scrollTop / maxScroll)) : 0;
        const top = clip.top + 2 + ratio * (track - height);
        const right = Math.max(2, Math.round(window.innerWidth - clip.right + 2));
        next = { ...next, v: { top, height, right, track } };
      }

      if (axes !== 'y' && clipW > 24 && node.scrollWidth > node.clientWidth + 1) {
        const track = clipW - 4;
        const width = Math.min(
          track,
          Math.max(24, Math.round((node.clientWidth / node.scrollWidth) * track)),
        );
        const maxScroll = node.scrollWidth - node.clientWidth;
        const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, node.scrollLeft / maxScroll)) : 0;
        const left = clip.left + 2 + ratio * (track - width);
        const bottom = Math.max(2, Math.round(window.innerHeight - clip.bottom + 2));
        next = { ...next, h: { left, bottom, width, track } };
      }

      setMetrics((previous) => (sameMetrics(previous, next) ? previous : next));
    };

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };

    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(node);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(node, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-expanded'],
    });
    node.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      node.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [targetRef, axes]);

  const startDrag = (axis: 'v' | 'h', event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const node = targetRef.current;
    const current = metricsRef.current;
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    const startPos = axis === 'v' ? event.clientY : event.clientX;
    const startScroll = axis === 'v' ? node.scrollTop : node.scrollLeft;
    const maxScroll =
      axis === 'v' ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth;
    const track = axis === 'v' ? current.v?.track : current.h?.track;
    const thumbSize =
      axis === 'v' ? current.v?.height : current.h?.width;
    if (!track || !thumbSize) return;
    const travel = Math.max(1, track - thumbSize);
    const ratio = maxScroll / travel;
    setDragging(axis);

    const onMove = (moveEvent: PointerEvent) => {
      const delta = (axis === 'v' ? moveEvent.clientY : moveEvent.clientX) - startPos;
      const next = Math.min(maxScroll, Math.max(0, startScroll + delta * ratio));
      if (axis === 'v') node.scrollTop = next;
      else node.scrollLeft = next;
    };
    const onEnd = () => {
      setDragging(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  if (!metrics.v && !metrics.h) return null;

  return (
    <>
      {metrics.v && (
        <div
          className={`scroll-overlay-thumb scroll-overlay-thumb--v ${dragging === 'v' ? 'is-dragging' : ''}`}
          style={{
            top: `${metrics.v.top}px`,
            right: `${metrics.v.right}px`,
            height: `${metrics.v.height}px`,
          }}
          onPointerDown={(event) => startDrag('v', event)}
          aria-hidden="true"
        />
      )}
      {metrics.h && (
        <div
          className={`scroll-overlay-thumb scroll-overlay-thumb--h ${dragging === 'h' ? 'is-dragging' : ''}`}
          style={{
            left: `${metrics.h.left}px`,
            bottom: `${metrics.h.bottom}px`,
            width: `${metrics.h.width}px`,
          }}
          onPointerDown={(event) => startDrag('h', event)}
          aria-hidden="true"
        />
      )}
    </>
  );
}
