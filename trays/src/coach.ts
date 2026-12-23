/** One line at a time, only while you need it, and never again once you've banked a chain. The clock waits until you've made something go bang. */
import type { Feast } from './feast.ts';

const KEYS = { bomb: '<b>X</b> Drop a bomb', pour: 'Hold <b>C</b> and walk: pour a line past the corn', whistle: '<b>Z</b> Whistle!', run: 'It follows your water. Keep pouring, keep moving!', bank: 'Let go of <b>C</b> and step off the water to keep it all', burnt: 'It caught you, and burnt the lot. Step off sooner!', again: 'Yours! Longer chains are worth more', lump: 'Blow up the sugar. There are things inside', pot: 'The coffee pot pinches corn. Blow it up and it gives it all back', leg: 'Fire on your heels? <b>X</b>, and the bang throws you clear' };
const THUMBS: typeof KEYS = { ...KEYS, bomb: '<b>Bomb</b> Drop one', pour: 'Hold <b>Pour</b> and walk: draw a line past the corn', whistle: '<b>Whistle</b>!', bank: 'Let go of <b>Pour</b> and step off the water to keep it all', leg: 'Fire on your heels? <b>Bomb</b>, and the bang throws you clear' };

export class Coach {
  private readonly done: boolean; private dropped = false; private banged = false; private poured = 0; private banked = 0; private burntAt = -1e9; private bankedAt = -1e9; private broke = false; private t = 0; private leg: boolean; private told = 0;
  constructor(done: boolean, leg: boolean) { this.done = done; this.leg = leg; }
  hear(kind: string) { if (kind === 'drop') this.dropped = true; if (kind === 'bang') this.banged = true; if (kind === 'bank') { this.banked++; this.bankedAt = this.t; } if (kind === 'spoilt') this.burntAt = this.t; if (kind === 'sugar') this.broke = true; }
  /** Nobody's first ten seconds should be spent watching a clock. */
  holding(s: Feast) { return s.index === 0 && !this.banged; }
  line(s: Feast, touch: boolean): string {
    const T = touch ? THUMBS : KEYS; this.t = s.t; if (s.kettle.pouring) this.poured++; if (s.index === 1) { if (s.t < 260 && !s.chain) return T.pot; if (s.t - s.flungAt < 60 && s.chain && s.chain.links > 3) this.leg = true; if (!this.leg && this.told < 420 && s.chain && s.burning && s.chain.links > 3) { this.told++; return T.leg; } } if (this.done || s.index > 0) return '';
    if (s.t - this.burntAt < 200) return T.burnt; if (s.t - this.bankedAt < 170 && this.banked === 1) return T.again; if (this.banked > 1 || (this.banked === 1 && this.broke)) return ''; if (this.banked === 1) return s.t - this.bankedAt < 700 ? T.lump : '';
    if (s.chain && s.burning) return s.chain.links < 8 ? T.run : T.bank; if (!this.dropped || (!s.bombs.length && !s.burning)) { if (!s.bombs.length) this.poured = 0; return T.bomb; } return this.poured < 55 ? T.pour : T.whistle;
  }
}
