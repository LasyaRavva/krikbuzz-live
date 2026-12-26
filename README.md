# Krikbuzz Live

A real-time cricket match centre. Every ball of an always-live demo match reaches every connected fan within a second. A fan who loses their connection catches up without missing a ball. Fans can also predict overs, chat, and ask the match questions.

| | |
|---|---|
| **Live app** | https://krikbuzz-live-920x.onrender.com |
| **API** | https://krikbuzz-api-m3w5.onrender.com (health: `/api/health`) |
| **Track** | Full Stack Developer, Build level, solo |
| **Docs** | This README, [ARCHITECTURE.md](./ARCHITECTURE.md) |

> **New to cricket?** Open the **Guide** page in the app: balls, overs, wickets, wides and run rate in one minute.

**Stack:** TypeScript, Node 22, Express 5, `ws`, MongoDB Atlas, React 19 + Vite, Groq (`gpt-oss` models).

---

## Feature status

| Req | Feature | Status | Evidence |
|---|---|---|---|
| M1 | Auth, roles `fan` and `admin`, enforced on the server | Done | unit test; admin-only `simulate` returns 403 for fans |
| M2 | Sequenced balls, correct scorecard (legal balls only, run rate) | Done | unit tests; `npm run verify` on the live server |
| M3 | WebSocket fan-out, reconnect replay by `seq` | Done | `npm run loadtest`: 50 clients, slowest gap under 1 s, 10 reconnects with no missed or repeated ball |
| M4 | Predictions: next over only, locked at over start, one per fan per over, scoring 10 / 3, live leaderboard | Done | unit test; checked in the live app |
| M5 | Chat: realtime, 5 messages per 10 s, AI moderation returns 422 | Done | unit test; checked in the live app |
| M6a | One AI commentary line for every ball, never blocking the feed | **Partial** | Every ball has a line. AI writes it while there is quota (about a third of lines); the rest are template lines, marked `source: template` (see "AI quota") |
| M6b | "Ask the match": grounded, refuses what the data cannot answer | Done | unit tests; checked in the live app |
| M7 | Responsive UI, loading / empty / error states, keyboard and screen reader basics | Done | checked on desktop and a phone-size view |
| G1 | Two WebSocket instances with Redis pub/sub | **Not done** | see "Scaling" in ARCHITECTURE.md |
| G2 | AI innings summary | **Not done** | |
| Bonus | Push notifications, PWA, voice | **Not done** | |

## Required endpoints (names kept exactly)

All JSON. Protected routes need `Authorization: Bearer <token>`.

| Method and path | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | none | `{ token, user }`. Creates a fan (admin only for the server's `ADMIN_EMAIL`). A `role` in the body is ignored. 409 if the email exists |
| `POST /api/auth/login` `{email,password}` | none | `{ token, user }`. 401 on wrong credentials |
| `GET /api/matches` | none | `{ matches: [{ id: "demo", status, innings, score }] }` |
| `GET /api/matches/:id/balls?since=<seq>` | none | `{ balls: [...] }`, every ball after `seq`. `?last=40` returns the newest 40 |
| `WS /ws?matchId=<id>&since=<seq>` | none | Replays every ball after `since`, then live. Each ball: `"type": "ball"` and an increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | fan | `bucket` is `0-5`, `6-10` or `11+`. 400 invalid, 409 locked or already predicted |
| `GET /api/matches/:id/leaderboard` | none | `{ leaderboard: [{ userId, name, points, predictions }] }` |
| `POST /api/matches/:id/chat` `{text}` | fan | 422 blocked by moderation, 429 over the rate limit |
| `POST /api/matches/:id/ask` `{question}` | fan | `{ answer }` |
| `POST /api/matches/:id/simulate` | **admin only** | Bowls one extra ball now. 403 for fans |

Extra endpoints: `GET /api/matches/:id/chat` (last 50 messages) and `GET /api/matches/:id/commentary?since=<seq>` (`[{ seq, text, source }]`).

WebSocket messages besides `ball`: `{"type":"commentary","seq","text","source"}` and `{"type":"chat","id","userId","name","text","ts"}`. Only `ball` messages carry the ball `seq`.

---

## Setup and run locally

Needs Node 22+, a free MongoDB Atlas cluster, and (optional) a Groq API key. Without a key the app still works: word-list moderation, template commentary, rule-based Ask.

```bash
# server
cd server
npm install
cp .env.example .env     # fill in the values
npm test                 # 14 tests
npm run dev              # http://localhost:4000

# web (second terminal)
cd web
npm install
npm run dev              # http://localhost:5173 (proxies /api and /ws to :4000)
```

### `.env.example` (`server/.env`)

```env
MONGODB_URI=mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/krikbuzz?retryWrites=true&w=majority
JWT_SECRET=change_me_to_a_long_random_string
# The email that becomes admin when it signs up
ADMIN_EMAIL=
GROQ_API_KEY=
# Optional
# GROQ_COMMENTARY_MODEL=openai/gpt-oss-20b
# GROQ_ASK_MODEL=openai/gpt-oss-120b
# GROQ_MODERATION_MODEL=openai/gpt-oss-120b
# COMMENTARY_AI_PER_MIN=6
# COMMENTARY_AI_PER_DAY=60
# BALL_INTERVAL_MS=2500
```

The connection string must include a database name (`/krikbuzz`). Use a different database for local and deployed servers: two servers writing one database stop each other. The web app reads `VITE_API_URL` (the API base URL in production, empty in development).

## Test logins

| Role | Email | Password |
|---|---|---|
| Fan | `Isharam2004@gmail.com` | `Isha@2204` |
| Admin | `admin@krikbuzz.app` | `Admin@123` |

Sign-ups are always **fans**. The account that signs up with the server's `ADMIN_EMAIL` becomes the **admin**. Its only extra power is `POST /api/matches/demo/simulate` (one extra ball), so a shared demo account is low risk.

## Tests and verification

```bash
cd server
npm test          # unit and contract-style tests (14)
npm run verify    # recalculates the live score with separate code
npm run loadtest  # 50 live clients, then 10 disconnect and reconnect
npm run ai-check  # calls Groq the way commentary does and prints the result
```

Set `API=https://<server>` to run `verify` and `loadtest` against a deployed server.

## Deployment

- **API:** Render web service, root `server`, build `npm install`, start `npm start`, `NODE_VERSION=22`, environment variables as above.
- **Web:** Render static site, root `web`, build `npm install --include=dev && npm run build`, publish `dist`, `VITE_API_URL=<API URL>`. Pages use `#/page` URLs, so no redirect rules are needed.
- Render free services sleep after 15 minutes without inbound HTTP traffic, and the simulator stops while asleep. An uptime monitor that calls `/api/health` every 5 minutes keeps it awake (a workaround, not a guarantee).

---

## AI usage log

**Tools:** Claude (chat) for design, code drafts, debugging and explanations; Groq `gpt-oss` models inside the product. Claude drafted most of the code. Every step was run, tested by hand and in the live app, and corrected from real failures.

### Where AI helped, how it was checked, what broke

| What AI did | How it was checked | What broke and the fix |
|---|---|---|
| Explained cricket and mapped it to the data model | Worked examples by hand; tests; `npm run verify` | First assumption was wrong: a wide or no-ball gives 1 run but is not a legal ball. Fixed in `score.ts` |
| Drafted simulator, scorecard, REST, WebSocket replay, MongoDB storage | Tests, restarts, rows in Atlas | Data went to the `test` database: the connection string had no database name |
| Auth, roles, admin-only route | Sign-up, login, 403 for fans, 200 for admin | The role is now decided only on the server (`ADMIN_EMAIL`) |
| Predictions with locking, a unique index and scoring | Double entry (409), waited for the over and read the leaderboard | The over changes every ~12 s, so a stale over number was locked |
| Chat rate limit and AI moderation | Normal, abusive and spam messages | A mild insult passed while the AI was rate limited: added a pattern for direct insults |
| AI commentary and Ask the match | Called them against the live server, read the logs | Everything returned HTTP 429. See "AI quota" |
| React app, pages, colours | Used it on desktop and phone size | First UI was one long page with a look I did not want. Rebuilt with separate pages, cricket colours, one row per over |
| `verify` and `loadtest` scripts | Ran against the live server | A suspicious duplicate in the feed led to a stricter `verify` and insert-only ball saving |
| Reconnect behaviour | Turned WiFi off and on with the page open: 69 + 2 + 5 = 76, no gap | A WebSocket may not close when WiFi drops. Added a watchdog: reconnect after 12 s of silence or when the browser is back online |

### What is not left to the AI

- **Correctness of scores:** unit tests, plus `npm run verify`, which recalculates from the raw balls with its own loop.
- **Numbers in AI output:** facts are calculated by code. Any number in AI text must already exist in those facts, otherwise the text is replaced.
- **Secrets:** API keys live in environment variables, never in the repo.
- **Roles:** the client can never choose its own role.

### AI quota

The Groq free tier used here allows 100 requests per model per day and 10 per minute. One AI call per ball (about 34,000 balls a day) is impossible, so:

- AI commentary runs only while someone is watching (an open WebSocket, or a match data request in the last minute).
- At most 6 calls per minute and 60 per day. Wickets, boundaries and extras get the full per-minute budget, ordinary balls half of it.
- After an HTTP 429 the commentary AI pauses for 60 seconds.
- Every ball still gets a line, and `source` says `ai` or `template`.
- Commentary, Ask and moderation use different models so their quotas do not compete.
- If the AI is unavailable, Ask answers common questions from the same facts with plain code.

With a paid key, raise `COMMENTARY_AI_PER_MIN` and `COMMENTARY_AI_PER_DAY` and every ball can use the AI.

## Known limitations

- One server instance only. The simulator runs inside it. A second instance is stopped by the conflict check.
- Chat and Ask rate limits live in memory (per instance, reset on restart).
- If AI moderation is down, moderation falls back to the word list (fail open) so chat keeps working.
- A fan offline for more than about 3000 balls (roughly two hours) cannot replay everything.
- Numbers written as words ("fifty") are not caught by the digit-based AI guard. Numbers shown to users come from code.
- Free-tier hosting limits apply (sleep, 100 AI requests per day).
