# token-radar-01-entry

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/juanpradana/token-radar-01-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/juanpradana/token-radar-01-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A calibrated token launch radar that ranks 226 pre-token DeFi protocols by implied launch value using a Theil-Sen fitted curve on 128 live peers, with category factors, growth/maturity tilts, and per-protocol farm plans.

## Run it

```sh
git clone https://github.com/juanpradana/token-radar-01-entry && cd token-radar-01-entry
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

With the sealed grader input mounted at `/input`, `node main.ts` writes `/output`: `board.json`, `data.js`, the dashboard, the screenshots and `dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
