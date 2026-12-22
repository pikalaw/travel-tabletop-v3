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
      { name: 'Declare attackers', rules: 'The active player chooses attackers; they tap unless they have vigilance. "Whenever … attacks" abilities trigger.', app: 'Asked only when something can attack. Then a window for the active player (the moment for "can\'t be blocked" abilities), then the defender; Pass says "go to blocks", or "nothing can block".' },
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
      <h3>How a turn works</h3>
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
      <p>Pass (›) answers a window in one tap, from the hand-off bar too, without showing your hand. Pass ahead (») passes until end of turn in one tap, out loud; it ends if the other player casts or triggers something. To keep a window later in the turn, for a trick after combat or at the end step, pass with › instead.</p>
    </div>
  );
}

/** Playing against a bot, Claude or Gemini (v3.5): what's different with one person at the device. */
export function BotHelp() {
  return (
    <>
      <h3>Playing a bot</h3>
      <p>Choose Claude or Gemini for Player 2 in setup, with a persona: the Teacher, the Trash-Talker, the Quiet Expert, or a character from Avatar (Aang, Katara, Sokka, Toph, Zuko, Azula, Iroh, Bumi or Wan Shi Tong), each with their own way of playing and taste in packets. Each bot plays through its own API with your key, which you add once in Settings on the home screen: an Anthropic key for Claude, a Google AI Studio key for Gemini. Setup offers a bot for each key you've added. Use a key made for this app, with a low monthly limit.</p>
      <p>With one person at the device nothing is ever blinded: the board faces you all game and your hand stays shown. The bot sees only what its seat may: never your hand, never its library.</p>
      <p>The bot's seat takes its persona's name: against Bumi, the board, the log and the chat say Bumi. While it decides, the footer says so ("Bumi is thinking…"). Every one of its decisions takes at least a second or two, even an obvious one, so how quickly it answers says nothing about its hand. Its moves play back like anyone's.</p>
      <p>Tap its name (💬) to chat. It answers right away, in its persona's voice, in a bubble over its battlefield; it may also say something with a move. A dot on its name means it said something while the board was covered. The whole chat is in the log. Chatting costs a little (about a cent a reply), and never talks the bot into a move.</p>
      <p>Undo takes back your own moves since the bot last acted, and back through one pass of the bot's made after your move: one Undo takes back both, and the bot is asked again. Its other moves stand. If you undo while the bot is thinking, it is told and asked again.</p>
      <p>The menu shows what the bot has cost in this game. Past the per-game limit (set in Settings) its turn pauses, and one tap allows more. If the bot can't be reached or your key is refused, the footer says so plainly, naming Claude or Gemini, with Retry.</p>
      <p>A reload or a closed app picks up where you left off, the bot's memory of the game included. "Download game record" in the menu saves the game with the bot's reasoning at each decision, and which model, prompt version and thinking level it played on, to share for analysis.</p>
    </>
  );
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  return <Sheet title="Help" onClose={onClose}><TurnHelp /><BotHelp /></Sheet>;
}
