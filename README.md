# Krikbuzz Live

A real-time cricket match centre. Every ball of an always-live demo match reaches every connected fan within a second. A fan who loses their connection catches up without missing a ball. Fans can also predict overs, chat, and ask the match questions.

- **Live app:** https://krikbuzz-live-920x.onrender.com
- **API:** https://krikbuzz-api-m3w5.onrender.com (health check: `/api/health`)
- **Round 2 track:** Full Stack Developer, Build level (solo)

> **Never watched cricket?** Open the **Guide** page in the app. It explains balls, overs, wickets, wides and run rate in one minute.

---

## Built with AI, and how I checked it

I built this solo with **Claude** as my main AI tool: for design discussions, drafting code, debugging, and explaining cricket, which I did not know when I started. At runtime the product also uses **Groq** models (commentary, Ask the match, chat moderation).

**My role:** I set the direction and made the product decisions: TypeScript and MongoDB, the cricket colour theme, separate pages instead of one long page, and how to handle the free AI quota. I set up and ran the infrastructure (Atlas, Groq, Render, uptime monitoring), tested every feature in the live app, and brought the problems back (the 429 quota errors, a model that no longer existed, a suspicious duplicate in the feed, a heading hidden under the header). The AI wrote most of the first drafts of the code.

How I did not just trust the AI's code:
- Scoring is covered by unit tests and by `npm run verify`, which recalculates the score from the raw balls with separate code.
- Realtime and reconnect are covered by `npm run loadtest` (50 clients, 10 reconnecting) against the live server.
- AI output is checked by code before users see it (see "Keeping the AI honest").

The full story of where AI helped, what it got wrong and how I fixed it is in [`AI_LOG.md`](./AI_LOG.md).

## What is built

| Requirement | Status | Where |
|---|---|---|
| **M1** Auth and roles (fan, admin) enforced on the server | Done | `server/src/auth.ts` |
| **M2** Live feed with sequence numbers, correct scorecard | Done | `simulator.ts`, `score.ts` |
| **M3** WebSocket fan-out, reconnect replay by `seq` | Done | `index.ts`, `web/src/useMatch.ts` |
| **M4** Predictions, locking, scoring, leaderboard | Done | `predictions.ts` |
| **M5** Chat, rate limit (5 per 10 s), AI moderation (422) | Done | `chat.ts`, `moderation.ts` |
| **M6a** One AI commentary line per ball, never blocking | Done, with a quota budget (see below) | `matchai.ts`, `ai.ts` |
| **M6b** "Ask the match", grounded, refuses what data cannot answer | Done | `matchai.ts`, `stats.ts` |
| **M7** Responsive UI, loading / empty / error states, keyboard and screen reader basics | Done | `web/` |
| **G1** Two WebSocket instances with Redis pub/sub | **Not done** | see "Scaling" |
| **G2** AI innings summary | **Not done** | |
| **Bonus** (push, PWA, voice) | **Not done** | |

## Architecture

```
 Browser (React, mobile-first)
   |  HTTPS REST                |  WebSocket  /ws?matchId=demo&since=<seq>
   v                            v
 +-----------------------------------------------+
 |  Node + Express API   |   WebSocket hub (ws)  |
 |  auth, balls, predictions, chat, ask          |
 |        ^                         ^            |
 |        |   ball simulator (3 s max interval)  |
 +--------|-------------------------|------------+
          v                         v
      MongoDB Atlas            Groq LLM API
 (users, balls, predictions,   (commentary, Ask,
  chat, commentary)             moderation)
```

One Node process owns the simulator, the REST API and the WebSocket hub. The newest 3000 balls are kept in memory for fast replay. MongoDB is the source of truth and survives restarts.

**Tech:** TypeScript everywhere, Node 22, Express 5, `ws`, MongoDB, React 19 + Vite, Groq (`gpt-oss` models).

## API contract

All JSON. Protected routes need `Authorization: Bearer <token>`.

| Method and path | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | none | Returns `{ token, user }`. Creates a **fan**, or an **admin** only if the email equals the server's `ADMIN_EMAIL`. A `role` in the request is ignored. 409 if the email exists. |
| `POST /api/auth/login` `{email,password}` | none | Returns `{ token, user }`. 401 on wrong credentials. |
| `GET /api/matches` | none | `{ matches: [{ id: "demo", status, innings, score }] }` |
| `GET /api/matches/:id/balls?since=<seq>` | none | `{ balls: [...] }` every ball after `seq`. `?last=40` returns the newest 40. Each ball includes `commentary` when known. |
| `GET /api/matches/:id/commentary?since=<seq>` | none | `{ commentary: [{ seq, text, source }] }`. `source` is `ai` or `template`. |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | fan | `bucket` is `0-5`, `6-10` or `11+`. 400 invalid, 409 locked or already predicted. |
| `GET /api/matches/:id/leaderboard` | none | `{ leaderboard: [{ userId, name, points, predictions }] }` |
| `POST /api/matches/:id/chat` `{text}` | fan | 422 if blocked by moderation, 429 over the rate limit. |
| `GET /api/matches/:id/chat` | none | Last 50 messages. |
| `POST /api/matches/:id/ask` `{question}` | fan | `{ answer }` |
| `POST /api/matches/:id/simulate` | **admin only** | Bowls one extra ball now. 403 for fans. |

### WebSocket `/ws?matchId=demo&since=<seq>`

The server first sends every stored ball with `seq > since`, in order, then live balls. Messages:

```jsonc
{ "type": "ball", "seq": 1204, "innings": 3, "over": 7, "ball": 2, "batter": "Arjun", "bowler": "Meher",
  "runs": 4, "extra": null, "wicket": false, "score": { "runs": 61, "wickets": 2, "overs": "6.1", "runRate": 9.84 } }
{ "type": "commentary", "seq": 1204, "text": "...", "source": "ai" }
{ "type": "chat", "id": "...", "userId": "...", "name": "Lasya", "text": "What a shot!", "ts": 1797936581347 }
```

Only `ball` messages carry a `seq`. Unknown matches are closed with code 1008.

## Key design decisions

**1. Reconnect without missing a ball.** Every ball has an increasing integer `seq`. The client remembers the last `seq` it saw and reconnects with `?since=<seq>` (exponential backoff, 1 s up to 8 s). In the connection handler the server sends the missed balls and adds the socket to the live set **in the same synchronous block**, so a new ball cannot slip in between replay and live. The client ignores any `seq` it already has, so overlap is harmless.

**2. Save first, then show.** `tick()` creates the next ball, saves it to MongoDB, then adds it to memory and broadcasts it. A ball a fan has seen is always stored, so a restart never loses it. Balls are created one at a time through a queue, so the timer and the admin `simulate` endpoint can never create the same `seq`. Saving is insert-only: if another process already wrote that `seq` with different content, the server exits instead of silently overwriting.

**3. The scorecard is calculated, never stored separately.** `scoreOf()` derives runs, wickets, legal balls, overs and run rate from the balls. A wide or no-ball adds 1 run and is **not** a legal ball, so it does not count towards the over. Each broadcast ball carries the score after that ball.

**4. Predictions.** Only the **next** over (the one that has not started) can be predicted. Once any ball of an over exists, it is locked (409). A unique index on `(userId, matchId, innings, over)` enforces one prediction per fan per over at the database level. When an over finishes, predictions are scored in the background: 10 for the right bucket, 3 for the adjacent bucket, 0 otherwise. Scoring is idempotent (already scored rows are skipped), and pending overs are settled again on startup.

**5. Chat.** A per-user sliding window allows 5 messages per 10 seconds (429). Moderation runs a word list and an insult pattern first, then the AI. Blocked messages return 422 and are never saved or broadcast.

**6. Keeping the AI honest.**
- All numbers come from code (`stats.ts`): leaders, totals, run rate. The AI only phrases them.
- Every number in an AI answer or commentary line must already exist in the facts it was given. Otherwise the answer is replaced (`grounded()` in `ai.ts`).
- Ask refuses (`answerable: false`) anything the recorded data cannot answer, such as predictions or other matches.
- The user's question is wrapped in `<q>` tags and treated as data, not instructions.
- If the AI is unavailable, common questions (top scorer, wickets, score, run rate, sixes, fours) are answered by plain code from the same facts. Unknown questions get a refusal.
- Commentary is generated **after** the ball is already live, in the background. If the AI is slow, down or ungrounded, a deterministic template line is used, and `source` says `template`.

## AI quotas, honestly

The Groq free tier used here allows **100 requests per model per day** and 10 per minute. One AI call per ball (about 34,000 balls a day) is impossible, so commentary is budgeted:

- - AI commentary runs only while someone is watching (an open WebSocket, or a match data request in the last minute).
- At most 6 calls per minute and 60 per day. Wickets, boundaries and extras get the budget first.
- After an HTTP 429 the commentary AI pauses for 60 seconds.
- Every ball still gets a line. `source: "template"` marks lines not written by the AI.
- Commentary, Ask and moderation use **different models**, so their quotas do not compete.

With a paid key, raise `COMMENTARY_AI_PER_MIN` and `COMMENTARY_AI_PER_DAY` and every ball can use the AI.

## Run locally

Requirements: Node 22+, a MongoDB Atlas free cluster, a Groq API key (optional, the app still works without it).

```bash
# server
cd server
npm install
cp .env.example .env      # fill in the values below
npm test
npm run dev               # http://localhost:4000

# web (second terminal)
cd web
npm install
npm run dev               # http://localhost:5173 (proxies /api and /ws to :4000)
```

### Environment variables (`server/.env`)

| Name | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | Include the database name, e.g. `.../krikbuzz?retryWrites=true&w=majority` |
| `JWT_SECRET` | yes | Long random string |
| `ADMIN_EMAIL` | no | The email that becomes **admin** when it signs up |
| `GROQ_API_KEY` | no | Without it: word-list moderation, template commentary, rule-based Ask |
| `GROQ_COMMENTARY_MODEL` | no | default `openai/gpt-oss-20b` |
| `GROQ_ASK_MODEL`, `GROQ_MODERATION_MODEL` | no | default `openai/gpt-oss-120b` |
| `COMMENTARY_AI_PER_MIN`, `COMMENTARY_AI_PER_DAY` | no | default 6 and 60 |
| `BALL_INTERVAL_MS` | no | default 2500 (must stay under 3000) |
| `PORT` | no | default 4000 |

Web: `VITE_API_URL` (the API base URL in production; empty in development).

### Creating an admin

Sign-ups are **fans**, even if the request body says `"role": "admin"`. Set `ADMIN_EMAIL` on the server, then sign up with exactly that email: that account becomes admin. Sign up with it right after deploying, before anyone else can. The role is saved with the user, so changing `ADMIN_EMAIL` later does not promote existing users.

**Demo admin for reviewers:** `<add the admin email: admin@krikbuzz.app and password: Admin@123 you created>`. The only admin power is `POST /api/matches/demo/simulate` (bowls one extra ball), so a public demo account is low risk.

## Tests and verification

```bash
cd server
npm test          # 14 tests
npm run verify    # checks the live match with a separate calculation
```

`npm test` covers: signup, login and role protection; scoring of wides; replay order; prediction locking, double entry and scoring; chat rate limit and moderation; AI guards, template fallback and the 429 pause; `seq` continuing after trimming.

`npm run verify` downloads the live balls and recalculates runs, wickets, overs and run rate with its own simple loop (it does not import `score.ts`). It also checks `seq` has no gaps and that every finished over has exactly 6 legal balls. Set `API=https://<server>` to check a deployed server.

## Deployment

- **API:** Render web service, root directory `server`, build `npm install`, start `npm start`, `NODE_VERSION=22`. Use a **separate database** (e.g. `krikbuzz_prod`) from local development. Two servers writing one database will stop each other.
- **Web:** Netlify, base directory `web`, build `npm run build`, publish `web/dist`, `VITE_API_URL=<Render URL>`. Routing uses `#/page` URLs, so no redirect rules are needed.
- Render free services sleep after 15 minutes without inbound HTTP traffic and the simulator stops while asleep. An uptime monitor that calls `/api/health` every 5 minutes keeps it awake. This is a workaround, not a guarantee.
- Memory keeps the newest 3000 balls. A job deletes balls older than the newest 20,000 every hour, so the free 512 MB database never fills.

## Scaling: what breaks first at 100,000 fans

**The single Node process's WebSocket fan-out.** Each ball is serialised once but written to every socket: 100,000 socket writes every 2.5 seconds on one event loop, plus memory per connection and file descriptor limits. This fails before the database does, because replays are served from memory.

What I would do, in order:
1. Run N hub instances behind a load balancer. One leader produces balls and publishes them to Redis pub/sub. Every instance subscribes and fans out to its own sockets (this is the G1 requirement, not built).
2. Replays from a shared recent-balls cache (Redis), not per-instance memory.
3. Reconnect with jitter. After a deploy or crash, 100,000 clients reconnecting together is the second failure.
4. Move chat, AI and prediction scoring off the hub so they cannot slow down the feed. Rate limits move to Redis.
5. Serve static assets from a CDN and cap AI calls per match, not per fan.

## Known limitations

- One server instance only. The simulator runs inside it. A second instance would fight over `seq` (the conflict check stops it).
- Chat and Ask rate limits live in memory, so they reset on restart and are per instance.
- If the AI moderation service is down, moderation falls back to the word list only (fail open) so chat keeps working.
- A fan offline for more than about 3000 balls (roughly two hours) cannot replay everything.
- Numbers written as words ("fifty") are not caught by the digit-based AI guard. Numbers shown to users come from code.
- Free tier hosting limits apply (sleep, 100 AI requests per day).

## Project structure

```
server/
  src/
    index.ts        HTTP routes, WebSocket hub, ball loop
    simulator.ts    ball generator (always-live demo match)
    score.ts        scorecard calculation
    auth.ts         signup, login, roles
    predictions.ts  locking, scoring, leaderboard
    chat.ts         chat and rate limit
    moderation.ts   word list + AI moderation
    ai.ts           LLM client, grounding guard, templates
    matchai.ts      commentary and Ask the match
    stats.ts        facts for the AI + rule-based answers
    db.ts           MongoDB collections and storage
  test/             unit and contract tests
  scripts/verify.ts independent check of the live match
web/
  src/pages/        Live, Predict, Chat, Ask, Guide, Login
  src/useMatch.ts   WebSocket + reconnect + replay hook
AI_LOG.md           where AI helped, how I checked it, what broke
```
