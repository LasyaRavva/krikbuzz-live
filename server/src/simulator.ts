import { Ball, scoreOf } from './score.js';

const BATTERS = ['Arjun', 'Kabir', 'Rohan', 'Ishan', 'Dev', 'Sameer', 'Nikhil', 'Varun', 'Aman', 'Yash', 'Tarun'];
const BOWLERS = ['Meher', 'Farhan', 'Joseph', 'Harjit', 'Pranav'];

export function createSimulator(random: () => number = Math.random, history: Ball[] = []) {
  const balls: Ball[] = [];
  let innings = 1, striker = 0, other = 1, nextIn = 2;

  /** Adds a ball and updates who is batting. Also used to restore saved balls. */
  function apply(b: Ball) {
    if (b.innings !== innings) { innings = b.innings; striker = 0; other = 1; nextIn = 2; }
    balls.push(b);
    if (balls.length > 4000) balls.splice(0, balls.length - 3000); // keep memory small on a server that never stops
    if (b.wicket) striker = nextIn++;
    if (b.runs % 2) [striker, other] = [other, striker];
    if (!b.extra && b.ball === 6) [striker, other] = [other, striker];
  }

  /** Creates the next ball without adding it, so it can be saved first. */
  function prepare(): Ball {
    let inn = innings, bat = striker;
    let s = scoreOf(balls, inn);
    if (s.wickets >= 10 || s.legal >= 120) { inn++; bat = 0; s = scoreOf(balls, inn); }
    const r = random();
    const extra = r < 0.04 ? 'wide' : r < 0.06 ? 'noball' : null;
    const wicket = !extra && random() < 0.05;
    const runs = wicket || extra ? 0 : [0, 0, 0, 1, 1, 1, 2, 4, 6][Math.floor(random() * 9)]!;
    const over = Math.floor(s.legal / 6);
    const ball: Ball = {
      type: 'ball', seq: (balls.at(-1)?.seq ?? 0) + 1, innings: inn, over: over + 1, ball: (s.legal % 6) + 1,
      batter: BATTERS[bat]!, bowler: BOWLERS[over % 5]!, runs, extra, wicket,
    };
    ball.score = scoreOf([...balls, ball], inn);
    return ball;
  }

  history.forEach(apply);

  return {
    balls,
    prepare,
    apply,
    since: (seq: number) => balls.filter((b) => b.seq > seq),
    bowl() { const b = prepare(); apply(b); return b; },
  };
}
