import { card } from '../script';

// Ruinous Waterbending: As an additional cost to cast this spell, you may waterbend {4}. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.) / All creatures get -2/-2 until end of turn. If this spell's additional cost was paid, whenever a creature dies this turn, you gain 1 life.
export default card({
  oracleId: '7d3a0216-871b-4c1b-adb1-de99b832f577',
  name: "Ruinous Waterbending",
  spell: {
    costOptions: [{ cost: {}, text: "Don't waterbend" }, { cost: { waterbend: 4 }, text: 'Waterbend {4}' }],
    effects: [
      { pump: { all: { types: ['Creature'] } }, power: -2, toughness: -2, duration: 'endOfTurn' },
      { if: { costPaid: 1 }, then: [{ delayed: { when: { dies: { types: ['Creature'] } }, effects: [{ gainLife: 'you', n: 1 }], text: 'Whenever a creature dies this turn, you gain 1 life.' }, thisTurn: true, repeats: true }] },
    ],
  },
});
