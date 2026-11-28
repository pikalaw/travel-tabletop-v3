/**
 * Swipes on a full card view's picture (as in v2): up, down, or sideways to the previous or next
 * card. The picture follows the finger while it moves.
 */
import { useRef, useState } from 'preact/hooks';

/** How far a finger moves before a swipe counts, and under which a press is a tap. */
const SWIPE_PX = 50;

export interface Swipes { up?: () => void; down?: () => void; side?: (step: 1 | -1) => void }

/** The picture's pointer handlers and its offset while dragged. */
export function useSwipe(on: Swipes) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null);
  return {
    style: shift ? { transform: `translate(${shift.x}px, ${shift.y}px)`, transition: 'none' } : undefined,
    onPointerDown: (e: PointerEvent) => { start.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); },
    onPointerMove: (e: PointerEvent) => { const s0 = start.current; if (s0) setShift({ x: e.clientX - s0.x, y: e.clientY - s0.y }); },
    onPointerCancel: () => { start.current = null; setShift(null); },
    onPointerUp: (e: PointerEvent) => {
      const s0 = start.current;
      start.current = null;
      setShift(null);
      if (!s0) return;
      const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
      if (-dy > SWIPE_PX && -dy > 1.5 * Math.abs(dx)) on.up?.();
      else if (dy > SWIPE_PX && dy > 1.5 * Math.abs(dx)) on.down?.();
      else if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) >= Math.abs(dy)) on.side?.(dx < 0 ? 1 : -1);
    },
  };
}
