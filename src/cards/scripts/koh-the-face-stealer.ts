import { card } from '../script';

// Koh, the Face Stealer: When Koh enters, exile up to one other target creature. / Whenever another nontoken creature dies, you may exile it. / Pay 1 life: Choose a creature card exiled with Koh. / Koh has all activated and triggered abilities of the last chosen card.
export default card({
  oracleId: '2bbb33e3-7d03-457c-92bb-b0c943615fa1',
  name: "Koh, the Face Stealer",
  triggered: [
    { when: { enters: {} }, self: true, targets: [{ objects: { types: ['Creature'], other: true }, upTo: true }], effects: [{ exile: { target: 0 }, linked: true }], text: 'When Koh enters, exile up to one other target creature.' },
    { when: { dies: { types: ['Creature'], token: false, other: true } }, effects: [{ may: [{ exile: 'triggerCard', linked: true }], text: 'exile it' }], text: 'Whenever another nontoken creature dies, you may exile it.' },
  ],
  activated: [{
    cost: { payLife: 1 },
    effects: [{ choose: { types: ['Creature'], zone: 'exile', exiledWithSource: true }, n: 1, text: 'Choose a creature card exiled with Koh', showsAbilities: true, then: [{ borrowAbilities: 'chosen' }] }],
    text: 'Pay 1 life: Choose a creature card exiled with Koh. Koh has all activated and triggered abilities of the last chosen card.',
  }],
});
