/**
 * Swipes on a full card view's picture (as in v2): up, down, or sideways to the previous or next
 * card. The picture stays in place while the finger moves; only the card it shows changes.
 */
import { useRef } from 'preact/hooks';

/** How far a finger moves before a swipe counts, and under which a press is a tap. */
const SWIPE_PX = 50;

export interface Swipes { up?: () => void; down?: () => void; side?: (step: 1 | -1) => void }

/** The picture's pointer handlers. */
export function useSwipe(on: Swipes) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: PointerEvent) => { start.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); },
    onPointerCancel: () => { start.current = null; },
    onPointerUp: (e: PointerEvent) => {
      const s0 = start.current;
      start.current = null;
      if (!s0) return;
      const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
      if (-dy > SWIPE_PX && -dy > 1.5 * Math.abs(dx)) on.up?.();
      else if (dy > SWIPE_PX && dy > 1.5 * Math.abs(dx)) on.down?.();
      else if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) >= Math.abs(dy)) on.side?.(dx < 0 ? 1 : -1);
    },
  };
}
