# Nhịp - nhịp tim, nhịp sống

Health and recovery dashboard. (Formerly Nhịp; renamed 9 Dec 2026 because Nhịp is the owner's name.)

A dark-mode daily recovery dashboard that turns last night's data into directions and an hour-by-hour action plan.

**Live:** https://www.duychinhdinh.com/nhip (on the owner's website; hosted by the `chinh-recovery` Vercel project; the old /chinh-recovery path redirects here)

## The pipeline

```
Helio Strap → Zepp → Apple Health → iOS Shortcut → Nhịp
                                     (#hrv=…&rhr=…&sleep=…)
   → history on this device → 30-day rolling baselines → score
   → day archetype → directions (stop / adjust / go) → schedule + mobility
```

Set-up guide for the Shortcut: [docs/APPLE_HEALTH_SHORTCUT.md](docs/APPLE_HEALTH_SHORTCUT.md).

## What it does

- **Apple Health sync:** the Shortcut fills in sleep, HRV and resting HR. You rate soreness and energy.
- **Personal baselines:** after 5 check-ins, HRV and resting HR are scored against your own 30-day mean and spread.
- **Recovery score (0–100%):** Sleep 35% · HRV & RHR 35% · Soreness 20% · Mental energy 10%. Ankle/hip stiffness counts double during sprain rehab.
- **Day archetype:** High Output (≥ 80%), Balanced Flow (50–79%), Active Restoration (< 50%).
- **Directions:** each tells you what to do and shows the number that triggered it. Covers HRV drops, raised resting HR, 3-night sleep debt, ankle flares, lower-body soreness, low energy and 3-day falling trends.
- **Adaptive schedule:** swaps training on low-HRV days, moves wind-down earlier under sleep debt, blocks football on ankle flares.
- **Calendar-aware plan (M9):** the Shortcut can send today's busy times (never titles) and a football kick-off. Movable blocks shift around meetings, deep work takes the longest free morning block, and a fixture adds the pre-match meal, FIFA 11+ warm-up and recovery dinner unless a stop direction rules football out. London weather adds indoor/outdoor and hydration notes, and a freshness banner warns when the newest data is 2+ days old.
- **Mobility panel** ranked by stiffness: Knee-to-Wall Pulses, 90/90 Hip Switches, Cossack Squats, World's Greatest Stretch, plus loaded drills on higher-recovery days.
- **Today card (M10):** five answers each morning, each with its number - what to train (strength / Zone 2 / mobility / rest, from the archetype, directions and weekly Zone 2 count), last coffee (bedtime − 8.8 h, earlier under sleep debt), dinner finished by (bedtime − 3 h, pre-match meal on football evenings), bedtime, and tomorrow's wake time (pulled earlier by an early first meeting, weekend jetlag kept under 1 h). A handstand ladder (wrist prep → freestanding hold) opens strength and mobility sessions as a 5–10 min skill block and progresses on logged holds. Exact times stay private: visitors see the session type and progress only.

## Run it

```bash
npm install
npm run dev     # http://localhost:5173/
npm test        # engine unit tests, no extra packages needed
```

Every push to `main` is tested and deployed by Vercel (`vercel.json` runs `npm test` before the build). GitHub Actions tests and builds every pull request.

## Project layout

```
src/
  engine.js            sync parsing, baselines, score, directions, schedule, mobility (pure JS)
  NhipDashboard.jsx   UI
  main.jsx, index.css
tests/engine.test.js   node:test suite for the engine
docs/                  Apple Health Shortcut guide
```

## Roadmap

- [x] Apple Health sync via Shortcut, 30-day backfill, cloud sync (Supabase)
- [x] Data quality: 2 years of history, ln(HRV) baselines, overnight HRV, bed/wake times, stale-quality guard
- [x] Data confidence and the ill / high-stress switch
- [x] Morning brief: train / cap / reduce / recover call, bedtime with coffee, dinner, shower and screens-off times, daily focus, fact of the day
- [x] 7-day HRV trend vs your normal range
- [x] Learned sleep need and body clock, late-night effects, HRV baseline shifts
- [x] M7 More from the Helio Strap: heart-rate training load, steps & active energy, overnight blood oxygen, sleep stages (Shortcut: `docs/APPLE_HEALTH_SHORTCUT.md` section 2c)
- [x] M8.1 Rule-based calisthenics sessions (Full A / Full B, your kit, 20/30/45 min) with balance in the mobility panel
- [x] M8.2 30-second session log and automatic progression (rungs up and down, bands as half a rung)
- [x] M8.4 AI trainer (rule-checked sessions with a rule-based fallback); M8.3 training week view still to do
- [x] M9 Day context: calendar busy times and football fixtures from the Shortcut, London weather notes, data-freshness warnings (owner request, 9 Dec 2026; Shortcut guide section 2e)
- [x] M10 Daily directives: Today card with the five answers (train what, coffee/dinner/bed/wake times with reasons), handstand ladder and skill block, Zone 2 gated by ankle phase, mobility/football progress (owner request, 9 Dec 2026)
- [ ] M11 Passive learning from strap, calendar and weather tags; does the score predict good sessions?
- [ ] M12 Brief API for the owner's morning briefing, public-safe dashboard, M8.3 week view

**Scope:** Nhịp uses what the Amazfit Helio Strap measures (via Zepp → Apple Health) plus the quick check-in ratings, and from M9 calendar busy times (never titles) and London weather. It stays a website, hosted on Vercel. Evening check-out, session logging, ankle tests, experiments, water/food targets, calendar and weather were removed on 19 Oct 2026. On 22 Oct 2026 two came back for M8: a quick session log (for progression) and an AI trainer that picks exercises within the engine's rules. On 9 Dec 2026 calendar and weather came back for M9 at the owner's request; the evening check-out stays out.

## Privacy

This repo is public; your data never enters it. Health numbers travel in the part of the link after `#`, which browsers don't send to servers, and history is stored only in your browser. Personal exports belong in `data/`, which is git-ignored.
