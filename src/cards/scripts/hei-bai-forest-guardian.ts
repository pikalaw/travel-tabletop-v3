import { TOKENS } from '../tokens';
import { card } from '../script';

// Hei Bai, Forest Guardian: When Hei Bai enters, reveal cards from the top of your library until you reveal a Shrine card. You may put that card onto the battlefield. Then shuffle. / {W}{U}{B}{R}{G}, {T}: For each legendary enchantment you control, create a 1/1 colorless Spirit creature token with "This token can't block or be blocked by non-Spirit creatures."
export default card({
  oracleId: '11e70692-2057-49c8-90e6-953362f4817f',
  name: "Hei Bai, Forest Guardian",
  triggered: [{ when: { enters: {} }, self: true, effects: [{ revealUntil: { subtypes: ['Shrine'] }, text: 'Shrine card' }], text: 'When Hei Bai enters, reveal cards from the top of your library until you reveal a Shrine card. You may put that card onto the battlefield. Then shuffle.' }],
  activated: [{
    cost: { mana: '{W}{U}{B}{R}{G}', tap: true },
    effects: [{ createToken: TOKENS.spirit, n: { count: { types: ['Enchantment'], supertypes: ['Legendary'], controller: 'you' } } }],
    text: '{W}{U}{B}{R}{G}, {T}: For each legendary enchantment you control, create a 1/1 colorless Spirit creature token with "This token can\'t block or be blocked by non-Spirit creatures."',
  }],
});
