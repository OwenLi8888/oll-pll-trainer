# Build: OLL/PLL Trainer + Alg Tracker (Next.js on Vercel)

I'm a CFOP speedcuber working toward a sub-15 Ao5 on 3x3. Build me a personal web app that (1) tracks every OLL and PLL case with its name, number, picture, my alg, and my learning status, and (2) trains me by flashing cases on screen so I can solve them on my physical cube. Deploy it to Vercel with persistent storage.

Before writing code, show me a short plan (stack, data model, pages, storage) and wait for my OK.

## Stack
- Next.js (App Router) + TypeScript + Tailwind.
- `cubing` (cubing.js) for all cube rendering and alg parsing/validation. Use `<twisty-player>` for 3D and its 2D last-layer view for thumbnails.
- Storage: Upstash Redis through the Vercel Marketplace (Vercel KV is sunset, do not use `@vercel/kv`). Use `@upstash/redis`.
- Deploy target: Vercel.

## Step 1: Seed data from JPerm
Source pages:
- https://jperm.net/algs/oll (57 cases)
- https://jperm.net/algs/pll (21 cases)

Write `scripts/scrape-jperm.ts` that pulls every case and outputs `data/seed.json`. For each case capture:
- `set`: "OLL" | "PLL"
- `number`: OLL 1 to 57 as JPerm lists them; PLL numbered 1 to 21 in JPerm's page order
- `jpermName`: JPerm's name for the case (e.g. "T", "Ga", OLL group names if shown)
- `group`: JPerm's grouping (e.g. "Adjacent Corner Swap", "Dot", "T-Shapes")
- `jpermAlg`: JPerm's primary alg, exactly as written
- `jpermAltAlgs`: any alternates shown on the page

Rules:
- Do NOT download or hotlink JPerm's images. Generate all case pictures ourselves from the alg with cubing.js (setup = inverse of the alg).
- If the page is JS-rendered or blocks fetching, try a headless browser (Playwright). If that also fails, stop and tell me; I'll paste the page text and you parse that instead.
- Commit `data/seed.json` so the app never depends on JPerm at runtime.

Validation script (`scripts/validate-seed.ts`), must pass before moving on:
- Exactly 57 OLL and 21 PLL, no duplicate numbers.
- Every alg parses in cubing.js.
- For OLL: applying the inverse of the alg to a solved cube leaves F2L solved and the last layer unoriented in a pattern; applying the alg then orients the LL (allow any AUF).
- For PLL: same idea, last layer oriented throughout, alg solves the cube up to AUF.
- Print any failures with case number and alg.

## Step 2: Data model
Each case record in the app:
```ts
type Status = "white" | "yellow" | "green"; // white = don't know, yellow = learning, green = learned
type Case = {
  id: string;            // e.g. "OLL-21", "PLL-T"
  set: "OLL" | "PLL";
  number: number;
  jpermName: string;     // immutable, from seed
  displayName: string;   // editable, defaults to jpermName (I'll define my own naming convention later)
  group: string;
  jpermAlg: string;      // immutable reference
  jpermAltAlgs: string[];
  myAlg: string | null;  // my custom alg; when null, use jpermAlg
  status: Status;        // default "white"
  notes: string;
  updatedAt: string;
};
```
Keep JPerm data and my edits separate: seed is static, my edits are an overlay keyed by `id`. That way re-seeding never wipes my data.

Also support importing a second alg set later: a page or modal where I paste JSON or CSV (`set,number,alg[,name]`) and it maps onto existing cases by set + number, writing into `myAlg` (and `displayName` if provided). Show a preview diff before applying.

## Step 3: Pages

### `/algs` (library)
- Grid of cards, filterable by set (OLL / PLL / both), status, and group. Search by number or name.
- Each card: 2D top-down LL picture (yellow top, with side stickers so PLL is readable), number, displayName, active alg, and a status chip colored white / yellow / green.
- Click the status chip to cycle white → yellow → green → white. Also allow bulk status change for a selected group.
- Counters at top: e.g. "OLL: 12 green, 8 yellow, 37 white".

### `/algs/[id]` (case detail)
- Large 3D `<twisty-player>` showing the case (setup = inverse of active alg, yellow on top, green front). Drag to orbit.
- Rotate controls: U, U', U2 buttons to change the AUF of the displayed case, and a "reset view" button.
- Play button that animates the alg solving the case.
- Edit `myAlg` in a text field. On save, validate with cubing.js that it solves the same case as `jpermAlg` up to AUF. If it doesn't, show a clear warning but still let me save.
- "Reset to JPerm alg" button. Show JPerm alg and alternates as reference.
- Edit displayName and notes. Status selector.

### `/train` (trainer)
- Settings panel:
  - Sets: OLL, PLL, or both.
  - Statuses to include: checkboxes for white, yellow, green (any combination).
  - Optional group filter.
  - Mode: auto-advance with a speed slider (1 to 30 seconds per case, step 0.5) OR manual (spacebar / tap for next).
  - Random AUF on each case: on by default.
  - Show alg: hidden by default, reveal with a key or tap.
  - View: 3D or 2D.
- Display: just the cube of the case, big and centered. I solve it on my physical cube.
- Selection: shuffle-bag (every case in the pool appears once before any repeats).
- Keyboard shortcuts: Space = next, A = reveal alg, P = pause, 1/2/3 = set status of the current case to white/yellow/green.
- Show a small progress line (e.g. "14 / 40 in this round") and a countdown bar in auto mode.
- Remember last-used trainer settings.

## Step 4: Persistence and auth
- Store my overlay (all user edits) plus trainer settings as one JSON document in Upstash Redis under a single key.
- Local-first: read/write localStorage immediately, then debounce-sync to the server (about 1 s). On load, fetch the server copy and take whichever has the newer `updatedAt` per case.
- API routes: `GET /api/state`, `PUT /api/state`.
- This is a single-user app, but it's on a public URL, so protect writes: env var `APP_PASSCODE`, a simple login page that sets an httpOnly cookie, and the API rejects writes without it. Reading the library without login is fine.
- Settings page with "Export backup" (download JSON) and "Import backup".

## Step 5: Deploy
- Init a git repo, push to GitHub (ask me for the repo name).
- Walk me through: `vercel link`, adding Upstash Redis from the Vercel Marketplace to the project, setting `APP_PASSCODE`, and `vercel --prod`.
- Put setup and deploy steps in README.md.

## Design
- Clean, dark-mode friendly, fast on mobile (I'll use the trainer on my phone propped next to my cube).
- Status colors must be obvious at a glance; white chip needs a border so it shows on light backgrounds.
- No em dashes anywhere in UI copy.

## Done means
- `scripts/validate-seed.ts` passes with 57 OLL + 21 PLL.
- I can mark statuses, edit an alg, refresh, open on another device after login, and see my changes.
- Trainer runs with any combination of status filters and the speed slider works.
- Deployed URL works on Vercel.
- Spot-check: show me screenshots of OLL 21, OLL 57, T-perm, and Ga-perm rendered next to the JPerm alg so I can confirm the pictures match.
