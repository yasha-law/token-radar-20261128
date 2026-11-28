# token-radar-20261128

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/yasha-law/token-radar-20261128/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/yasha-law/token-radar-20261128/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: a Node 22 program (standard library only) that reads the sealed DefiLlama snapshot of the protocol universe, finds the protocols that record no token yet, ranks them by an implied launch value, and hands in a static dashboard — the ranked board, a detail view for every protocol, filters, and a concrete farm plan for each row.

## The model

Every figure comes from the snapshot itself; no protocol name is special-cased.

```
implied value = TVL x peer multiple (category) x growth factor x maturity factor
```

- **Peer multiple** — for each category, the protocols whose token already trades give market cap / TVL ratios; the category's multiple is their median, combined with the all-market median in log space (6 pseudo-peers on the global side) and clamped to [0.02, 2.5]. Log space is the honest way to average ratios: a well-populated category keeps its own median, and one wild peer cannot pin a thin category. A category with no trading peers uses the global median.
- **Growth factor** — 1 + 0.35 x the 7-day TVL change, clamped to [-50%, +100%]; an unreported change scores a neutral 1.
- **Maturity factor** — 0.70 rising to 1.00 over 1,460 days tracked with no token recorded; an unknown listing date scores 0.85.

The factors are rounded to four decimals before they multiply, so any row can be recomputed from the figures printed on its detail view, to the dollar. The board covers the snapshot's whole watchlist and adds every other rankable pre-token protocol the watchlist leaves out, above the $50M floor as well as below it — 198 rows in all, the snapshot's complete rankable pre-token universe. Protocols whose token already trades are never ranked; the dashboard's Live view sets them aside with the market's own values, and its Peer multiples view shows every peer behind every multiple.

A protocol on the board *records no token* in DefiLlama's record as of the snapshot date (2026-11-14). That is all the snapshot can say; the implied value is this entry's own claim, not a prediction that a token will be issued.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Writes `board.json` (the ranked board), `data.js` (the dashboard's dataset), `dashboard/` and `screenshots/` (copied from this repository) and `dossier.json` (built with the vendored make.fun library) into the output directory. Run it twice and the bytes agree. The dashboard is a static page that renders with no network: open `out/dashboard/index.html`.

## Layout

- `main.ts` — the program: snapshot in, board + dashboard data + dossier out
- `lib/model.ts` — the peer-multiple model, the board builder and the farm-plan generator
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`
- `screenshots/` — the board, a detail view and a filtered view, captured from the page
- `vendor/makefun-board.ts` — the make.fun dossier library, vendored byte for byte from the kit

---

Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards
