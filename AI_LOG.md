# AI log

How I used AI on Krikbuzz Live, how I checked it, and what went wrong.

**Tools:** Claude (chat) for design, code drafts, debugging and explanations. Groq `gpt-oss` models inside the product (commentary, Ask the match, chat moderation).

> Edit the "In my own words" lines so they say what you actually did and understood. The walkthrough will ask about them.

## Summary

- I did not know cricket when I started. I used AI to explain it, then **proved the scoring correct with tests and a separate checker** instead of trusting the code.
- AI drafted most code. I ran every step on my machine, read the files, committed in small steps, and tested each feature by hand (PowerShell requests and the UI).
- I made the product decisions: TypeScript, MongoDB, Groq, the cricket colour theme, separate pages, and the AI quota strategy after I saw the real limits.

## Where AI helped, how I checked it, what broke

| # | What AI did | How I checked it | What broke and what I changed |
|---|---|---|---|
| 1 | Explained cricket (ball, over, wicket, wide, no-ball, run rate) and mapped it to the data model | Worked through examples by hand (an over with 2 wides and 1 no-ball is 9 balls; runs 1,0,4,0,2,1 plus 1 wide is 9 runs). Read `score.ts` line by line | My first guesses were wrong (said 5 and 8 instead of 7 and 9). Fixed my understanding: wides and no-balls give 1 run but are not legal balls |
| 2 | Drafted the ball simulator, scorecard, REST routes and WebSocket replay | `npm test`; opened `/balls?since=0` in the browser; checked `seq` rising | None at this stage. Wrote 2 tests first, then more |
| 3 | MongoDB setup and persistence (`db.ts`, save-then-show) | Restarted the server and checked `seq` continued. Looked at the collection in Atlas | Data went into the `test` database because my connection string had no database name. Added `/krikbuzz` to the URI |
| 4 | Signup, login, bcrypt hashing, JWT, roles, admin-only `simulate` | Signed up, saw `passwordHash` in Atlas (not the password), promoted my user to admin, called `simulate` as fan (403) and admin (ball) | My PowerShell commands got pasted together, and the server was not running ("Unable to connect"). Used two terminals |
| 5 | Predictions with locking, a unique index, and scoring after the over | Posted a prediction twice (409). Waited for the over to end and read the leaderboard (3 points, correct for a neighbouring bucket) | The over changes every ~12 s, so my old over number was locked (409). Changed the test to read the latest ball and predict `over + 1` |
| 6 | Chat with a rate limit and AI moderation | Normal message (201), abuse (422), 7 quick messages (5 ok, then 429) | The "useless fool" message was allowed because the AI was rate limited. Added an insult pattern that blocks direct insults without the AI |
| 7 | AI commentary and "Ask the match" using Groq | Called Ask, commentary and chat from PowerShell, then read the server log | Everything failed with HTTP 429. See "What went wrong" below |
| 8 | React app: live scoreboard, feed, predictions, chat, Ask, reconnect | Used the app in the browser, stopped the server to watch "Reconnecting…", started it again and checked no gaps | First UI was one long page and used a purple and blue look I did not want. Rebuilt it with separate pages (`#/live`, `#/predict`...), cricket colours (outfield green, white, ball red, pitch gold), and one row per over to reduce scrolling |
| 9 | `npm run verify`: an independent recalculation of the live match | Ran it against my server and read each PASS and FAIL line | A stricter version (no tolerance for 7-ball overs) was added after a screenshot showed `12.4` twice. The simulator test (6000 balls, 0 duplicates) and `verify` both passed afterwards, so I treated it as old data from earlier runs. I then made ball saving insert-only so two servers can never overwrite each other |
| 10 | Deployment plan and production changes (trim memory, prune old balls, separate database) | Read the Render free tier docs. Ran `npm test` (14 pass) and `npm run verify` locally before deploying | See "What went wrong" |
| 11 | Reconnect watchdog (reconnect after 12 s of silence or when the browser is back online) | Turned WiFi off and on with the page open and compared scores before and after (69 + 2 + 5 = 76) | A WebSocket does not always close when WiFi drops, so the UI could say "Live" while dead. Added the watchdog |

## What went wrong, and how I fixed it

1. **Groq 429 and a missing model.** The model AI first suggested (`llama-3.1-8b-instant`) was not in my account's model list. I called the models API, picked `gpt-oss-20b` and `gpt-oss-120b`, and raised the token limits because they are "thinking" models. Then my Groq limits page showed **100 requests per model per day**. One AI call per ball was impossible, so I changed the design:
   - AI commentary only while a fan is connected, at most 6 per minute and 60 per day, wickets and boundaries first.
   - A 60-second pause after a 429.
   - Template lines fill the rest, and each line records `source: ai` or `template`.
   - Commentary, Ask and moderation use different models so their quotas do not compete.
   - Ask falls back to plain code for common questions when the AI is down.
2. **A guard that was too forgiving.** The first `verify` allowed a number of short overs equal to the innings count, which on innings 41 would have hidden the 7-ball over I was worried about. I replaced it with two strict checks: no over above 6 legal balls, and every over except the last of an innings has exactly 6.
3. **Possible two writers on one database.** Saving used "replace or insert", so two servers could overwrite each other's ball. It is now insert-only and the server exits on a conflict.
4. **Unbounded growth.** The match never stops (about 34,000 balls a day). Memory keeps the newest 3000 balls, old balls are deleted hourly (keep 20,000), and `seq` is "last seq + 1" so trimming does not break numbering.
5. **Free hosting sleeps.** Render free services spin down after 15 minutes without inbound HTTP, which would stop the simulator. I added an uptime ping plan and documented that it is a workaround.

## What I did not leave to AI

- **Correctness of the scorecard.** Unit tests plus `npm run verify`, which recalculates from the raw balls with its own loop.
- **Numbers in AI answers.** Facts are calculated by code. Any number in an AI answer must already exist in the facts, otherwise the answer is blocked.
- **Secrets.** API keys are in `.env`, never in the repo or in chat. Sign-ups can never create an admin.
- **Role of AI at runtime.** The AI writes sentences. It never decides scores, predictions or who is blocked without a code check first.

## Where I would not trust the AI output without checking

- Cricket rules and edge cases (extras, end of innings): checked by tests and `verify`.
- Third-party limits and model names (Groq, Render): checked against the real dashboard and docs, not memory.
- Code that "looks right" but is untested against real services: I ran the server, MongoDB and Groq myself before moving on.

## In my own words

- **The bug that taught me the most:** I did not know cricket, so I got the over counting wrong. I thought a wide ball counts as a ball in the over. It does not: a wide or no-ball gives the batting team 1 run, but the ball is bowled again. So an over with 2 wides and 1 no-ball has 9 balls, not 6. I fixed it in `score.ts` (only legal balls count) and wrote `npm run verify`, which recalculates the score with its own separate code, so I do not have to trust my own cricket knowledge.

- **One thing I changed my mind about:** I first planned one AI commentary line for every ball. Then I saw my Groq limit: only 100 requests per model per day, and the match has a ball every 2.5 seconds. Instead, AI commentary runs only while a fan is watching, with a per-minute and per-day budget, and a template line fills the rest. Each line is marked `ai` or `template`, so I am not hiding it.

- **How reconnect replay works:** Every ball has a number called `seq` that only goes up. The browser remembers the last `seq` it received. If the connection drops, it reconnects with `?since=<that seq>`. The server first sends every ball after that number, in order, and in the same step adds the client to the live list, so no ball can slip in between. The browser ignores any `seq` it already has, so repeats do no harm.

- **How I stop the AI from inventing stats:** The numbers (top scorer, runs, wickets) are calculated by my code, not by the AI. The AI only turns them into a sentence. If the AI writes a number that is not in the facts I gave it, I throw its answer away. If the data cannot answer a question, such as "who will win the World Cup?", it must say so. If the AI is down, common questions are answered by plain code.

- **What breaks first at 100,000 fans:** The single Node.js server that sends every ball to every connected fan. That is 100,000 sends every 2.5 seconds, and it would run out of CPU and connections before the database has trouble. The second problem is everyone reconnecting at once after a restart. The fix is several servers with Redis pub/sub, one of them creating the balls, and clients reconnecting with a random delay. I did not build this.
