const TERMS = [
  ['Ball', 'One delivery by the bowler. The feed shows one row per ball.'],
  ['Over', 'A set of 6 legal balls. "13.2" means the 2nd ball of the 14th over.'],
  ['Runs', 'Points scored. A boundary is 4 runs, over the rope is 6.'],
  ['Wicket (W)', 'The batter is out. After 10 wickets, the innings ends.'],
  ['Wide (Wd) / No-ball (Nb)', 'A bad delivery. The batting team gets 1 extra run and the ball is bowled again, so it is not counted in the over.'],
  ['Innings', 'One team batting. Here an innings lasts 20 overs or 10 wickets.'],
  ['Run rate (RR)', 'Average runs per over: total runs divided by overs.'],
];

export default function Guide() {
  return (
    <>
      <h1>New to cricket?</h1>
      <p className="muted">Everything you need to follow the match in one minute.</p>
      <section className="card"><dl>{TERMS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      <section className="card">
        <h2>How the game on this site works</h2>
        <ol className="steps">
          <li>The demo match never stops. Every ball appears live on the Live page.</li>
          <li>Before an over starts, predict its runs on the Predict page. 10 points for the right range, 3 for the neighbour.</li>
          <li>Chat with other fans. Abuse is blocked and you can send 5 messages per 10 seconds.</li>
          <li>Ask the match a question. Answers use only recorded data and never guess.</li>
        </ol>
      </section>
    </>
  );
}
