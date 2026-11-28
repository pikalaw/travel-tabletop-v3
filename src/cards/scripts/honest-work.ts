import { tapForMana } from '../keywords';
import { card } from '../script';

// Honest Work: Enchant creature an opponent controls / When this Aura enters, tap enchanted creature and remove all counters from it. / Enchanted creature loses all abilities and is a Citizen with base power and toughness 1/1 and "{T}: Add {C}" named Humble Merchant. (It loses all other creature types and names.)
export default card({
  oracleId: '12956c07-e679-471b-8dcb-2a2d15b0be55',
  name: "Honest Work",
  spell: { effects: [], enchant: { types: ['Creature'], controller: 'opponent' } },
  triggered: [{ when: { enters: {} }, self: true, effects: [{ tap: 'attachedTo' }, { removeAnyCounters: 'all', on: 'attachedTo' }], text: 'When this Aura enters, tap enchanted creature and remove all counters from it.' }],
  statics: [{
    effect: { affects: 'attachedTo', removeAllAbilities: true, setSubtypes: ['Citizen'], setBase: [1, 1], setName: 'Humble Merchant', grants: { activated: [tapForMana('C')] } },
    text: 'Enchanted creature loses all abilities and is a Citizen with base power and toughness 1/1 and "{T}: Add {C}" named Humble Merchant.',
  }],
});
