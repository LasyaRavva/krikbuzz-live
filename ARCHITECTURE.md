# Architecture

## Overview

One Node process owns the ball simulator, the REST API and the WebSocket hub. MongoDB is the source of truth. The newest 3000 balls are also kept in memory so replays and the scoreboard never wait on the database. A React app talks to the API over HTTPS and to the hub over one WebSocket.

```mermaid
flowchart LR
  subgraph Browser["Browser (React, mobile-first)"]
    UI["Pages: Live, Predict, Chat, Ask, Guide, Login"]
    Hook["useMatch: REST bootstrap + WebSocket + reconnect"]
  end
  subgraph Server["Node process (Express + ws)"]
    API["REST API: auth, matches, predictions, chat, ask"]
    Hub["WebSocket hub"]
    Sim["Ball simulator (one ball every 2.5 s)"]
    Mem[("Newest 3000 balls in memory")]
    AI["AI helpers: commentary, Ask, moderation"]
  end
  DB[("MongoDB Atlas")]
  LLM["Groq LLM API"]

  UI --> Hook
  Hook -- "HTTPS" --> API
  Hook -- "WebSocket /ws?since=seq" --> Hub
  Sim -- "1 save" --> DB
  Sim -- "2 apply" --> Mem
  Sim -- "3 broadcast" --> Hub
  API --> DB
  API --> Mem
  AI --> LLM
  AI --> DB
  Sim -. "after the ball is live" .-> AI
```

## The life of one ball

```mermaid
sequenceDiagram
  participant T as Timer (every 2.5 s)
  participant Q as Queue (one at a time)
  participant S as Simulator
  participant D as MongoDB
  participant H as WebSocket hub
  participant A as AI (background)
  T->>Q: next ball
  Q->>S: prepare (seq = last + 1, score after this ball)
  S->>D: insert ball
  D-->>S: saved
  S->>S: apply to memory
  S->>H: broadcast {type: ball, seq, ...}
  H-->>H: send to every open socket
  S-)A: commentary (if someone is watching and budget allows)
  A-->>H: {type: commentary, seq, text, source}
  S-)S: settle predictions if the over just finished
```

A ball is saved before it is shown, so a ball a fan has seen is never lost on restart. The `simulate` endpoint uses the same queue, so the timer and an admin can never create the same `seq`.

## Reconnect without missing a ball

```mermaid
sequenceDiagram
  participant C as Client
  participant H as Hub
  C->>H: connect /ws?matchId=demo&since=1200
  Note over H: one synchronous block, nothing can interleave
  H-->>C: ball 1201
  H-->>C: ball 1202
  H-->>C: ball 1203 (missed while offline)
  H->>H: add socket to the live set
  H-->>C: ball 1204 (live)
  Note over C: ignores any seq it already has
```

- Every ball has an increasing integer `seq`. The client keeps the last one.
- On a drop it reconnects with `since=<last seq>` using backoff (1 s up to 8 s).
- The server sends the missed balls and adds the socket to the live set in the same synchronous block, so no new ball can slip between replay and live.
- A watchdog forces a reconnect after 12 s without messages (a ball comes every ~2.5 s) and when the browser reports it is back online, because a dropped network does not always close a WebSocket.

## Data model (MongoDB)

| Collection | Fields | Indexes and notes |
|---|---|---|
| `users` | `email`, `name`, `passwordHash` (bcrypt), `role` (`fan` or `admin`) | unique `email` |
| `balls` | `seq`, `type`, `innings`, `over`, `ball`, `batter`, `bowler`, `runs`, `extra` (`wide`, `noball` or null), `wicket`, `score` `{runs, wickets, legal, overs, runRate}` | unique `seq`. Only the newest 20,000 are kept (hourly cleanup) |
| `predictions` | `userId`, `name`, `matchId`, `innings`, `over`, `bucket`, `points` (null until scored) | unique `(userId, matchId, innings, over)`: one prediction per fan per over, enforced by the database |
| `chat` | `userId`, `name`, `text`, `ts` | index on `ts` |
| `commentary` | `seq`, `text`, `source` (`ai` or `template`) | unique `seq`, pruned with the balls |

`score` on a ball is the scorecard after that ball. The scorecard is always derived from balls by `scoreOf()` (a wide or no-ball adds 1 run and is not a legal ball), never stored as a separate number that could drift.

## Components

| File | Responsibility |
|---|---|
| `server/src/index.ts` | HTTP routes, WebSocket hub, the one-at-a-time ball queue |
| `simulator.ts` | Generates balls, keeps the in-memory window, rebuilds state from saved balls |
| `score.ts` | Scorecard calculation |
| `auth.ts` | Sign-up, login, JWT, roles |
| `predictions.ts` | Which over can be predicted, locking, scoring, leaderboard |
| `chat.ts`, `moderation.ts` | Chat, rate limit, word list + AI moderation |
| `ai.ts`, `matchai.ts`, `stats.ts` | LLM client, grounding guard, commentary, Ask, facts for the AI, rule-based answers |
| `db.ts` | Collections, insert-only ball saving, pruning |
| `web/src/useMatch.ts` | Bootstrap, WebSocket, reconnect, replay, dedupe by `seq` |
| `web/src/pages/*` | One file per page, hash routes (`#/live`, `#/predict`, ...) |
| `server/scripts/*` | `verify` (independent check), `loadtest`, `ai-check` |

## Key rules

- **Predictions:** only the next over that has not started can be predicted (409 otherwise). Scored after the over: 10 for the right bucket, 3 for the adjacent one. Scoring is idempotent and pending overs are settled again on startup.
- **Chat:** a per-user sliding window allows 5 messages per 10 s (429). Moderation runs a word list and an insult pattern first, then the AI. Blocked messages return 422 and are neither saved nor broadcast.
- **Roles:** decided on the server. A `role` in a request body is ignored. Only the email in `ADMIN_EMAIL` becomes admin at sign-up.

## Keeping the AI honest

1. All numbers (leaders, totals, run rate) are calculated by code in `stats.ts`. The AI only phrases them.
2. Every number in an AI answer or commentary line must already exist in the facts given to it (`grounded()`), otherwise the text is replaced.
3. Ask must set `answerable: false` for anything the data cannot answer (predictions, other matches, opinions).
4. The user's question is wrapped in `<q>` tags and treated as data, not instructions.
5. Commentary is generated after the ball is live. If the AI is slow, down or ungrounded, a template line is used and `source` says `template`.
6. If the AI is unavailable, Ask answers common questions with plain code from the same facts.

## Trade-offs

| Decision | Why | Cost |
|---|---|---|
| Single process: simulator, API and hub together | Simplest way to guarantee ordered, gap-free balls | One instance only. A second would fight over `seq` (the conflict check stops it) |
| Save to the database before broadcasting | A ball a fan saw is never lost | Adds the database write time (tens of ms) before each broadcast |
| Newest 3000 balls in memory, 20,000 in the database | The match never stops (about 34,000 balls a day) and free Atlas has 512 MB | Replay works for about two hours offline |
| Insert-only ball saving | Two servers can never silently overwrite each other's balls | The second server exits instead of recovering |
| AI budgeted per minute and per day, template fallback | The free tier allows 100 requests per model per day | Only part of the commentary is AI text. Marked by `source` |
| Different models for commentary, Ask and moderation | Separate daily quotas | Three models to configure |
| Moderation fails open (word list only) when the AI is down | Chat keeps working | A subtle insult can pass during an AI outage |
| In-memory rate limits | No extra service | Reset on restart, not shared between instances |
| Leaderboard refreshed by polling every 5 s | Simple, scoring is not time critical | Not instant. Balls and chat are pushed |
| JWT (7 days) kept in `localStorage` | Simple, works across tabs | Readable by any script on the page, so an XSS bug would expose it |
| Hash routing (`#/predict`) | Static hosting with no redirect rules | URLs have a `#` |
| `tsx` runs TypeScript directly on the server | No build step to deploy | Slightly slower start than compiled JavaScript |

## Scaling: what breaks first at 100,000 fans

**The single process's WebSocket fan-out.** Each ball is serialised once but written to every socket: 100,000 writes every 2.5 s on one event loop, plus memory per connection and file descriptor limits. This fails before the database does, because replays are served from memory.

Plan, in order (not built, this is the G1 requirement):
1. N hub instances behind a load balancer. One leader creates balls and publishes them to Redis pub/sub. Every instance subscribes and fans out to its own sockets.
2. Replays from a shared recent-balls cache (Redis) instead of per-instance memory.
3. Reconnect with random jitter. After a deploy or crash, 100,000 clients reconnecting together is the second failure.
4. Move chat, AI and prediction scoring off the hub so they cannot slow the feed. Rate limits move to Redis.
5. Serve static assets from a CDN and cap AI calls per match, not per fan.

## Deployment

Render web service (API) and Render static site (web), MongoDB Atlas free cluster, Groq free tier. An uptime monitor calls `/api/health` every 5 minutes so the free web service does not sleep. Use a separate database for local development and for the deployed server.
