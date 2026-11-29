/**
 * Help: how a turn works (PRD, "Help: how a turn works"). The turn's phases and steps, and what the
 * app does in each. Static text in the app, so it works offline. Keep it in step with the windows in
 * host/controller.ts (`stopsHere`) and principle 5 in the PRD.
 */
import { Sheet } from './Sheets';

interface Step { name: string; rules: string; app: string }
interface Phase { name: string; steps: Step[] }

const TURN: Phase[] = [
  {
    name: 'Beginning phase',
    steps: [
      { name: 'Untap', rules: 'The active player untaps their permanents. Nobody gets priority.', app: 'Happens by itself.' },
      { name: 'Upkeep', rules: '"At the beginning of your upkeep" abilities trigger. Players get priority.', app: 'Passes by itself, unless something triggers: then the other player gets a window to respond.' },
      { name: 'Draw', rules: 'The active player draws a card (the player who goes first skips it on turn 1). Players get priority.', app: 'The draw happens by itself; the step passes unless something triggers.' },
    ],
  },
  {
    name: 'First main phase',
    steps: [
      { name: 'Main phase', rules: 'With an empty stack, the active player may play one land a turn and cast creatures, sorceries, artifacts and enchantments. Sagas get a lore counter.', app: 'A window for the active player. Pass says what comes next: "go to combat", or "skip combat, nothing can attack".' },
    ],
  },
  {
    name: 'Combat phase',
    steps: [
      { name: 'Beginning of combat', rules: 'The last moment before attackers are chosen.', app: 'Passes by itself.' },
      { name: 'Declare attackers', rules: 'The active player chooses attackers; they tap unless they have vigilance. "Whenever … attacks" abilities trigger.', app: 'Asked only when something can attack. Then the defender gets a window; Pass says "go to blocks", or "nothing can block".' },
      { name: 'Declare blockers', rules: 'The defending player chooses blockers.', app: 'Asked only when something can block. Either way, then a window for the active player, then the defender.' },
      { name: 'Combat damage', rules: 'Attackers and blockers deal damage. With first strike or double strike, there is a first-strike damage step before it.', app: 'Happens by itself, played back for both players. An attacker\'s split among several blockers is asked only when it matters.' },
      { name: 'End of combat', rules: '"At end of combat" effects happen.', app: 'Passes by itself.' },
    ],
  },
  {
    name: 'Second main phase',
    steps: [
      { name: 'Main phase', rules: 'Like the first: a land if none was played this turn, and sorcery-speed spells.', app: 'A window for the active player. Pass: "end the turn".' },
    ],
  },
  {
    name: 'Ending phase',
    steps: [
      { name: 'End step', rules: '"At the beginning of the end step" abilities trigger. Players get priority.', app: 'A window for the other player: the last chance to act this turn.' },
      { name: 'Cleanup', rules: 'The active player discards down to seven cards; damage wears off and "until end of turn" effects end. Normally nobody gets priority.', app: 'Asks only for the discard, when there is one.' },
    ],
  },
];

export function TurnHelp() {
  return (
    <div class="help" data-testid="turn-help">
      <p>A turn has five phases; three are split into steps. If no creature attacks, the blockers and damage steps are skipped.</p>
      {TURN.map((phase, i) => (
        <section key={phase.name}>
          <h3>{i + 1}. {phase.name}</h3>
          {phase.steps.map((st) => (
            <div class="help-step" key={st.name}>
              <b>{st.name}.</b> {st.rules}
              <p class="dim">In the app: {st.app}</p>
            </div>
          ))}
        </section>
      ))}
      <h3>Whenever something goes on the stack</h3>
      <p>The player who didn't put it there gets a window to respond. Your own priority after you cast is passed for you.</p>
      <h3>Passing</h3>
      <p>Pass (›) answers a window in one tap, from the hand-off bar too, without showing your hand. Pass ahead (») passes this combat (offered until combat is over) or until end of turn, out loud; it ends if the other player casts or triggers something.</p>
    </div>
  );
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  return <Sheet title="How a turn works" onClose={onClose}><TurnHelp /></Sheet>;
}
