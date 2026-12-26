import { useEffect, useRef, useState } from 'react';
import { useMatch } from './useMatch';
import { useRoute } from './router';
import { loadAuth, saveAuth } from './auth';
import { Icon } from './ui';
import Live from './pages/Live';
import Predict from './pages/Predict';
import Chat from './pages/Chat';
import Ask from './pages/Ask';
import Guide from './pages/Guide';
import Login from './pages/Login';

const NAV = [['live', 'Live'], ['predict', 'Predict'], ['chat', 'Chat'], ['ask', 'Ask'], ['guide', 'Guide']] as const;
const STATUS = { live: 'Live', loading: 'Connecting…', reconnecting: 'Reconnecting…' } as const;

export default function App() {
  const m = useMatch();
  const route = useRoute();
  const [auth, setAuth] = useState(loadAuth);
  const main = useRef<HTMLElement>(null);
  useEffect(() => { main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); document.title = `Krikbuzz Live · ${route[0]!.toUpperCase()}${route.slice(1)}`; }, [route]);
  const logout = () => { saveAuth(null); setAuth(null); };

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <div className="wrap bar">
          <a className="brand" href="#/live">KRIKBUZZ <b>LIVE</b></a>
          <nav aria-label="Main">
            {NAV.map(([id, label]) => (
              <a key={id} href={`#/${id}`} aria-current={route === id ? 'page' : undefined}><Icon name={id} /><span>{label}</span></a>
            ))}
          </nav>
          <div className="acct">
            <span role="status" className={`pill ${m.status}`}>{STATUS[m.status]}</span>
            {auth ? (
              <>
                <span className="avatar" role="img" aria-label={`Logged in as ${auth.user.name}`} title={auth.user.name}>{auth.user.name.trim()[0]?.toUpperCase()}</span>
                <button className="iconbtn" onClick={logout} aria-label="Log out" title="Log out"><Icon name="logout" /></button>
              </>
            ) : (
              <a className="iconbtn" href="#/login" aria-label="Log in or sign up" title="Log in"><Icon name="user" /></a>
            )}
          </div>
        </div>
        {route !== 'live' && m.score && (
          <div className="mini"><div className="wrap" aria-label="Current score"><b>{m.score.runs}/{m.score.wickets}</b> · {m.score.overs} overs · RR {m.score.runRate}</div></div>
        )}
        {m.error && <p role="alert" className="alert">Cannot reach the server. Retrying…</p>}
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        {route === 'live' && <Live m={m} />}
        {route !== 'live' && (
          <div className="wrap">
            {route === 'predict' && <Predict m={m} auth={auth} />}
            {route === 'chat' && <Chat m={m} auth={auth} />}
            {route === 'ask' && <Ask auth={auth} />}
            {route === 'guide' && <Guide />}
            {route === 'login' && <Login onAuth={setAuth} />}
            {!['predict', 'chat', 'ask', 'guide', 'login'].includes(route) && <p className="empty">Page not found. <a href="#/live">Go to the live match</a></p>}
          </div>
        )}
      </main>
    </>
  );
}
