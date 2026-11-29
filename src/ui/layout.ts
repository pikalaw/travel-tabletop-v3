/**
 * Landscape (PRD, "Board layout"): on a screen wider than tall and at least 700 px wide (a tablet,
 * or a large phone turned sideways), the board takes the left and a side column the right: the turn
 * line or the stack, the log, the prompt and the footer. Below that, the portrait layout.
 */
import { useEffect, useState } from 'preact/hooks';

export const LANDSCAPE = '(orientation: landscape) and (min-width: 700px)';

const query = () => (typeof matchMedia === 'function' ? matchMedia(LANDSCAPE) : null);

/** Whether the landscape layout applies now; follows the device as it turns. */
export function useLandscape(): boolean {
  const [on, setOn] = useState(() => !!query()?.matches);
  useEffect(() => {
    const q = query();
    if (!q) return undefined;
    const change = () => setOn(q.matches);
    q.addEventListener('change', change);
    return () => q.removeEventListener('change', change);
  }, []);
  return on;
}
