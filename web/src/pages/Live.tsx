import { useMemo } from 'react';
import type { Ball, MatchState } from '../useMatch';
import { BallTag } from '../ui';

const overRuns = (bs: Ball[]) => bs.reduce((t, b) => t + b.runs + (b.extra ? 1 : 0), 0);

export default function Live({ m }: { m: MatchState }) {
  const last = m.balls.at(-1);
  const thisOver = last ? m.balls.filter((b) => b.innings === last.innings && b.over === last.over) : [];

  // One row per over, newest first. Fewer rows than ball by ball, so less scrolling.
  const overs = useMemo(() => {
    const g: { key: string; over: number; balls: Ball[] }[] = [];
    for (const b of m.balls) {
      const key = `${b.innings}-${b.over}`;
      if (g.at(-1)?.key === key) g.at(-1)!.balls.push(b); else g.push({ key, over: b.over, balls: [b] });
    }
    if (g.length > 1 && g[0]!.balls[0]!.ball !== 1) g.shift(); // oldest over was cut in half, hide it
    return g.reverse().slice(0, 6);
  }, [m.balls]);

  const moments = [...m.balls].reverse().filter((b) => b.wicket || b.runs >= 4).slice(0, 5);

  return (
    <>
      <section className="band" aria-label="Live score">
        <div className="wrap band-in">
          <div>
            <p className="eyebrow">Demo match · Innings {last?.innings ?? 1}</p>
            {m.score ? (
              <>
                <div className="bigscore" aria-label={`${m.score.runs} runs for ${m.score.wickets} wickets`}>{m.score.runs}<span>/{m.score.wickets}</span></div>
                <p className="meta">{m.score.overs} overs · Run rate {m.score.runRate}</p>
              </>
            ) : <div className="bigscore">–</div>}
          </div>
          <div className="thisover">
            <h2>This over{last ? ` · over ${last.over}` : ''}</h2>
            {thisOver.length ? <div className="dots">{thisOver.map((b) => <BallTag key={b.seq} b={b} />)}</div> : <p>Waiting for the first ball…</p>}
            {last && <p className="latest">{m.notes[last.seq] ?? `${last.bowler} to ${last.batter}`}</p>}
          </div>
        </div>
      </section>
      <div className="wrap grid">
        <section className="card" aria-labelledby="ov">
          <h2 id="ov">Recent overs</h2>
          {!overs.length && <p className="empty">No balls yet.</p>}
          <ul className="overs">
            {overs.map((o) => {
              const wk = o.balls.filter((b) => b.wicket).length;
              return (
                <li key={o.key}>
                  <div className="ovhead"><strong>Over {o.over}</strong><span>{overRuns(o.balls)} runs{wk ? ` · ${wk} wkt` : ''}</span></div>
                  <div className="dots">{o.balls.map((b) => <BallTag key={b.seq} b={b} />)}</div>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="card" aria-labelledby="km">
          <h2 id="km">Key moments</h2>
          <p className="muted small">Wickets, fours and sixes</p>
          {!moments.length && <p className="empty">Nothing yet.</p>}
          <ul className="moments">
            {moments.map((b) => (
              <li key={b.seq}><BallTag b={b} /><div><strong>{b.over - 1}.{b.ball}</strong> {b.bowler} to {b.batter}<small>{m.notes[b.seq] ?? ''}</small></div></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
