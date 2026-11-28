import { card } from '../script';

// Suspicious Bookcase: Defender / {3}, {T}: Target creature can't be blocked this turn.
export default card({
  oracleId: 'ca611c90-7753-43dd-af91-81694d004eeb',
  name: "Suspicious Bookcase",
  activated: [{ cost: { mana: '{3}', tap: true }, targets: [{ objects: { types: ['Creature'] } }], effects: [{ continuous: { restricts: [{ cantBeBlockedBy: {} }] }, on: { target: 0 }, duration: 'endOfTurn' }], text: '{3}, {T}: Target creature can\'t be blocked this turn.' }],
});
