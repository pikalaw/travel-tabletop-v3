/**
 * Shared moments (PRD, "Players and the shared device", principle 2): what both players watch, so
 * both hands are blinded while it plays back. A step is one worth watching when a spell or ability
 * resolved, or combat damage was dealt. The session blinds on it and the playback shows it, from
 * this one test, so the two never disagree. Only public facts (the event log) are read.
 */
import type { GameState } from '../engine/types';

const RESOLVES = / resolves$| does nothing: /;

/** What a step from `a` to `b` did that both players watch: the resolution line, if any, and its other lines. */
export function watched(a: GameState, b: GameState): { resolved: string | undefined; lines: string[] } | null {
  const fresh = b.events.slice(a.events.length).map((e) => e.text).filter(Boolean); // public lines only
  const resolved = fresh.find((t) => RESOLVES.test(t));
  // Damage dealt without anything resolving is combat damage (the only other kind comes from a resolution).
  const combat = !resolved && fresh.some((t) => / deals \d+ damage to /.test(t));
  if (!resolved && !combat) return null;
  return { resolved, lines: fresh.filter((t) => !RESOLVES.test(t)) };
}

/** Whether anything between states `from` and `to` (indices) is a shared moment. */
export function sharedMoment(states: readonly GameState[], from: number, to: number): boolean {
  for (let i = Math.max(from, 0) + 1; i <= to; i++) if (watched(states[i - 1]!, states[i]!)) return true;
  return false;
}
