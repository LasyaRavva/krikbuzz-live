import { Ball, scoreOf } from './score.js';

/** Every number the AI is allowed to use comes from here, calculated by code, not by the AI. */
export type Facts = ReturnType<typeof buildFacts>;

export function buildFacts(balls: Ball[]) {
  if (!balls.length) return { noData: true };
  const last = balls.at(-1)!.innings;
  const detail = (innings: number) => {
    const rows = balls.filter((b) => b.innings === innings);
    const bat = new Map<string, { name: string; runs: number; ballsFaced: number; fours: number; sixes: number }>();
    const bowl = new Map<string, { name: string; wickets: number; runsConceded: number; legalBalls: number }>();
    for (const b of rows) {
      const x = bat.get(b.batter) ?? { name: b.batter, runs: 0, ballsFaced: 0, fours: 0, sixes: 0 };
      x.runs += b.runs;
      if (!b.extra) x.ballsFaced++;
      if (b.runs === 4) x.fours++;
      if (b.runs === 6) x.sixes++;
      bat.set(b.batter, x);
      const y = bowl.get(b.bowler) ?? { name: b.bowler, wickets: 0, runsConceded: 0, legalBalls: 0 };
      y.runsConceded += b.runs + (b.extra ? 1 : 0);
      if (!b.extra) y.legalBalls++;
      if (b.wicket) y.wickets++;
      bowl.set(b.bowler, y);
    }
    const batters = [...bat.values()], bowlers = [...bowl.values()];
    const max = <T,>(xs: T[], key: (x: T) => number) => xs.reduce((a, c) => (key(c) > key(a) ? c : a), xs[0]!);
    return {
      innings, score: scoreOf(balls, innings), batters, bowlers,
      leaders: {
        topScorer: max(batters, (x) => x.runs), mostWickets: max(bowlers, (x) => x.wickets),
        mostSixes: max(batters, (x) => x.sixes), mostFours: max(batters, (x) => x.fours),
      },
    };
  };
  return {
    note: 'Each innings is 20 overs. Answer for currentInnings unless the question names another.',
    currentInnings: detail(last),
    previousInnings: last > 1 ? detail(last - 1) : null,
    totalBallsBowled: balls.length,
  };
}

const REFUSAL = "I can only answer from this match's recorded balls, and that isn't in the data.";

/** Plain-code answers for common questions. Used when the AI is unavailable. Zero AI quota, cannot invent anything. */
export function answerFromFacts(question: string, facts: Facts): string {
  if (!facts.currentInnings) return REFUSAL;
  const c = facts.currentInnings, L = c.leaders, n = c.innings, t = question.toLowerCase();
  if (/most wickets|top wicket|best bowler|leading wicket/.test(t)) return `${L.mostWickets.name} has the most wickets in innings ${n}: ${L.mostWickets.wickets}.`;
  if (/sixes/.test(t)) return L.mostSixes.sixes ? `${L.mostSixes.name} has the most sixes in innings ${n}: ${L.mostSixes.sixes}.` : `No sixes yet in innings ${n}.`;
  if (/fours/.test(t)) return L.mostFours.fours ? `${L.mostFours.name} has the most fours in innings ${n}: ${L.mostFours.fours}.` : `No fours yet in innings ${n}.`;
  if (/top scor|highest scor|best bat|most runs/.test(t)) return `${L.topScorer.name} is the top scorer in innings ${n} with ${L.topScorer.runs} runs.`;
  if (/run rate/.test(t)) return `The run rate in innings ${n} is ${c.score.runRate}.`;
  if (/wicket/.test(t)) return `${c.score.wickets} wickets have fallen in innings ${n}.`;
  if (/score|how many runs|total/.test(t)) return `Innings ${n}: ${c.score.runs}/${c.score.wickets} after ${c.score.overs} overs.`;
  return REFUSAL;
}
