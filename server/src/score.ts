export interface Ball {
  type: 'ball'; seq: number; innings: number; over: number; ball: number;
  batter: string; bowler: string; runs: number;
  extra: 'wide' | 'noball' | null; wicket: boolean;
  score?: { runs: number; wickets: number; legal: number; overs: string; runRate: number }; // score after this ball
}

/** Scorecard is always derived from balls, so it can't drift from them. */
export function scoreOf(balls: Ball[], innings: number) {
  let runs = 0, wickets = 0, legal = 0;
  for (const b of balls) {
    if (b.innings !== innings) continue;
    runs += b.runs + (b.extra ? 1 : 0);
    if (b.wicket) wickets++;
    if (!b.extra) legal++;
  }
  return {
    runs, wickets, legal,
    overs: `${Math.floor(legal / 6)}.${legal % 6}`,
    runRate: legal ? Number(((runs * 6) / legal).toFixed(2)) : 0,
  };
}
