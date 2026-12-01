# OLL/PLL Trainer

A personal app for learning CFOP last layer algorithms on a 3x3. It tracks all 57 OLL and 21 PLL
cases (picture, alg, status, notes), drills them by flashing cases to solve on a physical cube, and
times the solves with per-session statistics.

Next.js, TypeScript, Tailwind, cubing.js and Upstash Redis, deployed on Vercel.

## Run locally

Needs Node 22.3 or newer.

```sh
npm install                  # also turns on the pre-commit secret scan
cp .env.example .env.local   # then set APP_PASSCODE (and Upstash values if you want sync)
npm run dev
```

Without Upstash values the app still works and keeps edits in the browser. `.env.local` is ignored
by git. The build needs no secrets at all.

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests |
| `npm run build && npm run e2e` | Browser tests against a fake Upstash server (`npx playwright install chromium` once) |
| `npm run scrape` | Rebuild `data/seed.json` from JPerm |
| `npm run defaults` | Rebuild `data/defaults.json` from `oll_algs.csv` and `pll_algs.csv` |
| `npm run validate` | Check every case and alg in the seed and the defaults |
| `npm run secrets` | Scan the working tree for secrets |
| `npm run secrets:history` | Scan the full git history for secrets |

GitHub runs all of these on every push (`.github/workflows/checks.yml`).

## Deploy to Vercel

Secrets live only in Vercel project environment variables. Never put real values in a committed file.

1. Install the CLI and link the project:
   ```sh
   npm i -g vercel
   vercel link
   ```
2. Add storage: in the Vercel dashboard open the project, then Storage, then Upstash for Redis from
   the Marketplace. Create a database and connect it to **Production only**. The app reads
   `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which the integration adds, or
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
3. Set the passcode. Use a long random one, since it also signs the login cookie:
   ```sh
   vercel env add APP_PASSCODE production
   ```
   Changing it later logs every device out.
4. Optional: `vercel env add PUBLIC_READ production` (see below).
5. Deploy:
   ```sh
   vercel --prod
   ```

Environment variable changes apply on the next deploy.

### Preview deployments

Previews share the same environment variables unless you say otherwise, so a preview of any branch
could write to your real data. Do at least one of these:

- Scope the Redis URL and token variables to **Production only** (Project
  Settings, Environment Variables). Previews then run without server storage.
- Turn on Deployment Protection for previews (Project Settings, Deployment Protection).

Scoping the variables is the safer choice, because it holds even if a preview link leaks.

## Access

`PUBLIC_READ` controls who can look:

- Anything except `true` (the default): the passcode gates the whole site. Visitors see only the
  login page and `GET /api/state` returns 401.
- `true`: anyone can view the library and trainer read-only. **This includes your statuses, algs,
  names, notes and times.** Writes, import and settings still need the passcode.

The rule lives in `src/proxy.ts` (Next.js 16 renamed middleware to proxy) and covers pages and API
routes together; the API checks again itself. Built JavaScript files are always reachable, but they
only hold code, JPerm's public data and the default algs and statuses.

Login uses a constant-time check, allows 5 attempts per IP every 15 minutes, and sets a signed,
httpOnly, Secure, SameSite=Lax cookie for 30 days. Search engines are told not to index the site.

## Using it

- **Library:** click a cube to turn it clockwise; the angle is saved. Algs are always shown as written. Click the rest of the box to switch status. Edit opens the case.
- **Case page:** save several algs and pick one to use. Picking another alg resets the saved angle,
  which belonged to the old one. It also lists the times recorded on the case.
- **Trainer:** set the pace in seconds per case or cases per 60 seconds. Orientation is either your
  saved angle, or random from the turns you tick. Smart practice shows learning, slow, failed and
  neglected cases more often and says why it picked each one; it never repeats a case back to back.
  The gear (or G) opens every setting. Start (or S) hides the navigation bar and runs automatic
  cases; Esc or S ends it. The trainer fits the window without scrolling.
  Cases are mixed unless Blocked by group is on. Review picks learning cases and learned ones not seen
  for a week. Marking a case green asks first unless it came up three times without a step back. Each
  round of three or more cases ends with a short summary.

Split recognition, with the solve timer, hides the case until you start. Press once when you know
the alg and again when it is done; the Times page shows both per case.

## Timer

The Timer page gives scrambles for a full solve, cross, cross + first pair, OLL and PLL. OLL and PLL
scrambles leave only the last layer, and you choose which statuses, groups and angles come up. Each
kind of solve has its own statistics.

With inspection on, the first press starts 15 seconds; hold and let go to start the solve. Starting
after 15 seconds adds 2 seconds, and after 17 it is a DNF.

One press stops a solve. With Time each stage on, each press in a full solve ends a stage instead:
Cross, F2L, OLL, then PLL, which stops the timer. Cross + first pair works the same way with its two stages.

Scrambles come from cubing.js (MPL-2.0 OR GPL-3.0-or-later). `scripts/vendor-cubing.mjs` copies the
files its worker needs to `public/vendor` before every dev run and build.

## Times

Turn on **Solve timer** on the Train page. Hold space (or the timer box) until it turns green, let go
to start, and press any key or tap anywhere to stop. Esc stops it as a DNF. The running clock can be
hidden; the result always shows. Each time is saved with its case and session.

Settings can import a csTimer export. Pick what each session holds; importing the same file again
adds only what is new.

Solves timed in stages also get best, mean, ao5 and share of the solve per stage.

The Times page lists every solve with +2, DNF and delete, shows current and best single, mo3, ao5,
ao12, ao50 and ao100 plus the mean, and sorts by any column. Filter by session, case or status, or
compare totals by case and by session. Averages drop the best and worst 5% (at least one each). In
the By case and By session tables, average means ao5 and best mean is the best mo3.

## Recorded sessions and analysis

Analysis, Recorded session shows a scramble per solve and times it as usual while a phone films in
slow motion. A flash of codes at the start (and the end, if you want drift corrected) ties the video
to the app's clock. The video stays on your computer; only results are uploaded.

```sh
python -m venv processor/.venv
processor/.venv/Scripts/activate            # source processor/.venv/bin/activate elsewhere
pip install -r processor/requirements.txt
cp processor/.env.example processor/.env    # then fill in APP_URL and PROCESSOR_TOKEN
python -m processor run --video session.mov --session <id>
python -m pytest processor
```

It finds each solve and writes a report, `segments.json` and pictures of every start and stop to
`processor/data/<id>/`, which git ignores. `--clips` adds a video of each solve. Reading the moves
from the video is not built yet, so for now moves are typed in on the solve's page. Use the original
file from the phone: an edited or shared slow motion video changes speed and is refused.

The analysis works from any list of moves (`MoveSource` in `src/lib/moves.ts`). Solves that need
review stay out of every average unless you count them.

Recognition is the pause before a step's first move and execution is the rest, as TPS uses. A pair
counts as done the first time that many pairs are solved with the cross. The cross has to be white.

Solves live in Postgres when `DATABASE_URL` is set (the free Neon plan in the Vercel Marketplace) and
are copied over from Redis the first time. The Redis copy is kept. Analysis needs Postgres; the rest
does not. Set `PROCESSOR_TOKEN` to 32 or more random characters in the app and in `processor/.env`.
It can only read a session and send results.

## Your data

JPerm's data (`data/seed.json`) is static. `oll_algs.csv` and `pll_algs.csv` hold the algs and statuses cases
start with; run `npm run defaults` after changing them. They are public, like the rest of the repository. Your edits are a separate overlay: saved in the browser
at once, synced to Redis about a second later, sending
only what changed, newest edit per case
and per solve wins. Re-scraping never
touches them. Settings, Export backup downloads to your browser only. Files named `*.backup.json`
and anything in `backups/` are ignored by git and blocked by the pre-commit hook.

If a secret is ever committed, rotate it in Upstash first. Removing it from history is not enough.

## Credits

Case names, groupings and algorithms the CSV files do not replace come from [JPerm](https://jperm.net):
[OLL](https://jperm.net/algs/oll) and [PLL](https://jperm.net/algs/pll). Case images are rendered
with [cubing.js](https://js.cubing.net/cubing/) from the algorithms. No images are copied from JPerm.
This project is not affiliated with JPerm.

Code is under the [MIT License](LICENSE), which does not cover the algorithm data credited above.
