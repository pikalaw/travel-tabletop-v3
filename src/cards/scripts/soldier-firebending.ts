import { firebending } from '../keywords';
import { card } from '../script';

// Soldier (token): Firebending 1 (Whenever this token attacks, add {R}. This mana lasts until end of combat.)
export default card({
  oracleId: '768c67a6-a6d0-4001-a252-72ae24b2829e',
  name: "Soldier",
  triggered: [firebending(1)],
});
