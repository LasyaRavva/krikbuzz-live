# AI log
| Date | What AI did | How I checked it | What broke / what I changed |
|---|---|---|---|
| 21 Dec | Added MongoDB persistence | Checked Atlas and restarted server | Data went to "test" DB; added /krikbuzz to the URI |

| 22 Dec | Predictions, locking, scoring | Tried POST twice, checked leaderboard | Over changes every ~12s, so my test used an old over number and got 409. Used the latest ball to pick the next over |