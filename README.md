# Engineering Impact Dashboard (PostHog/posthog)

Single-page, auditable dashboard for ranking the top 5 engineers by impact over the last 90 days.

## Setup

1. Install dependencies:
```bash
npm install
```
2. Configure environment variables:
```bash
cp .env.example .env.local
```
3. Set `GITHUB_TOKEN` in `.env.local`.

## Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Generate snapshot

`GITHUB_TOKEN` is required.

```bash
npm run snapshot
```

This generates `data/impact-cache.snapshot.json` using GitHub REST data and the existing scoring pipeline.

## API

- Endpoint: `GET /api/impact`
- Force refresh: `GET /api/impact?refresh=1`
- Cache behavior:
  - in-memory TTL cache (`IMPACT_TTL_MINUTES`, default `30`)
  - preflight budget gate (`IMPACT_MIN_REFRESH_REMAINING`, default `500`)
  - stale cache fallback on refresh failures
  - snapshot fallback from `data/impact-cache.snapshot.json` when no live cache exists

## Verification

```bash
npm run lint
npm test
npm run build
```

## Scoring summary

- Delivery, Leverage, Quality pillars with weights `0.5 / 0.3 / 0.2`
- Log normalization with robust fallback:
  - normalize each pillar by `log1p(raw) / log1p(maxRaw)`
  - if `maxRaw == 0`, normalized score is `0`
- Balance factor penalizes one-dimensional profiles
- Self-reviews are excluded from leverage scoring
- Review pagination is capped at 100 reviews per PR and disclosed in metadata
