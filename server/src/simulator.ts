import { Ball, scoreOf } from './score.js';

const BATTERS = ['Arjun', 'Kabir', 'Rohan', 'Ishan', 'Dev', 'Sameer', 'Nikhil', 'Varun', 'Aman', 'Yash', 'Tarun'];
const BOWLERS = ['Meher', 'Farhan', 'Joseph', 'Harjit', 'Pranav'];

export function createSimulator(random: () => number = Math.random) {
  const balls: Ball[] = []; // TODO: move to MongoDB
  let innings = 1, striker = 0, other = 1, next = 2;

  return {
    balls,
    since: (seq: number) => balls.filter((b) => b.seq > seq),
    bowl(): Ball {
      let s = scoreOf(balls, innings);
      if (s.wickets >= 10 || s.legal >= 120) {
        innings++; striker = 0; other = 1; next = 2;
        s = scoreOf(balls, innings);
      }
      const r = random();
      const extra = r < 0.04 ? 'wide' : r < 0.06 ? 'noball' : null;
      const wicket = !extra && random() < 0.05;
      const runs = wicket || extra ? 0 : [0, 0, 0, 1, 1, 1, 2, 4, 6][Math.floor(random() * 9)]!;
      const over = Math.floor(s.legal / 6);
      const ball: Ball = {
        type: 'ball', seq: balls.length + 1, innings, over: over + 1, ball: (s.legal % 6) + 1,
        batter: BATTERS[striker]!, bowler: BOWLERS[over % 5]!, runs, extra, wicket,
      };
      balls.push(ball);
      if (wicket) striker = next++;
      if (runs % 2) [striker, other] = [other, striker];
      if (!extra && s.legal % 6 === 5) [striker, other] = [other, striker];
      return ball;
    },
  };
}
