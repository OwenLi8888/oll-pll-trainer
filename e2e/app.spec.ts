import { expect, test, type Page } from "@playwright/test";

const PRIVATE = "http://localhost:3301";
const PUBLIC = "http://localhost:3302";
const passcode = process.env.E2E_PASSCODE!;

async function login(page: Page) {
  await page.goto(`${PRIVATE}/login`);
  await page.getByLabel("Passcode").fill(passcode);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${PRIVATE}/algs`);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}
/** Changes trainer settings in the sheet, then closes it. */
async function inSettings(page: Page, change: (sheet: ReturnType<Page["getByRole"]>) => Promise<unknown>) {
  await page.getByRole("button", { name: "Settings" }).click();
  const sheet = page.getByRole("dialog", { name: "Trainer settings" });
  await expect(sheet).toBeVisible();
  await change(sheet);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
}
const synced = (page: Page) =>
  page.waitForResponse(
    (r) => r.url().endsWith("/api/state") && r.request().method() === "PUT" && r.ok(),
  );

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:3399/reset");
  await request.post("http://localhost:3397/reset");
});

test("private site shows only login", async ({ page, request }) => {
  for (const path of ["/", "/algs", "/algs/PLL-T", "/train", "/timer", "/times", "/import", "/settings", "/record", "/analysis", "/nope"]) {
    const res = await request.get(PRIVATE + path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers().location).toContain("/login");
  }
  const rsc = await request.get(`${PRIVATE}/algs?_rsc=1`, { headers: { rsc: "1" }, maxRedirects: 0 });
  expect(rsc.status()).toBe(307);
  expect((await request.get(`${PRIVATE}/api/state`)).status()).toBe(401);
  expect((await request.put(`${PRIVATE}/api/state`, { data: {} })).status()).toBe(401);
  expect((await request.get(`${PRIVATE}/robots.txt`)).ok()).toBe(true);
  await page.goto(`${PRIVATE}/train`);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("link")).toHaveCount(0);
});

test("public site is read only", async ({ page, request }) => {
  const state = await request.get(`${PUBLIC}/api/state`);
  expect(state.status()).toBe(200);
  expect((await state.json()).canWrite).toBe(false);
  const put = await request.put(`${PUBLIC}/api/state`, { data: { version: 1, cases: {} } });
  expect(put.status()).toBe(401);
  expect((await request.get(`${PUBLIC}/settings`, { maxRedirects: 0 })).status()).toBe(307);
  await page.goto(`${PUBLIC}/algs`);
  await expect(page.getByText("Read only")).toBeVisible();
  for (const name of [/Change status/, /Rotate/])
    await expect(page.getByRole("button", { name }).first()).toBeDisabled();
  const readOnlyCard = page.getByTestId("OLL-1");
  await readOnlyCard.click({ position: { x: 4, y: 4 } });
  await expect(readOnlyCard).toHaveAttribute("data-status", "white");
  await page.goto(`${PUBLIC}/algs/PLL-T`);
  await expect(page.getByText("Read only")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save alg" })).toHaveCount(0);
  await page.goto(`${PUBLIC}/train`);
  await inSettings(page, (s) => s.getByRole("tab", { name: "PLL" }).click());
  await expect(page.getByTestId("progress")).toHaveText("1 / 21");
});

test("login cookie, rate limit and logout", async ({ page, request }) => {
  const res = await request.post(`${PRIVATE}/api/login`, { data: { passcode } });
  const cookie = res.headers()["set-cookie"];
  for (const part of ["HttpOnly", "Secure", "Max-Age=2592000", "Path=/"])
    expect(cookie).toContain(part);
  expect(cookie.toLowerCase()).toContain("samesite=lax");

  await login(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(/\/login/);
  await page.goto(`${PRIVATE}/algs`);
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);

  for (let i = 0; i < 5; i++) {
    const bad = await request.post(`${PRIVATE}/api/login`, { data: { passcode: "wrong" } });
    expect(bad.status()).toBe(401);
  }
  // Even the right passcode is refused once limited.
  const limited = await request.post(`${PRIVATE}/api/login`, { data: { passcode } });
  expect(limited.status()).toBe(429);
});

test("edits survive refresh and reach a second device", async ({ page, browser }) => {
  await login(page);
  const wait = synced(page);
  const chip = page.getByTestId("PLL-T").getByRole("button", { name: /Change status/ });
  await chip.click();
  await chip.click();
  await expect(page.getByTestId("count-PLL")).toHaveText("1 green, 0 yellow, 20 white");
  await wait;
  await page.reload();
  await expect(page.getByTestId("count-PLL")).toHaveText("1 green, 0 yellow, 20 white");

  await page.goto(`${PRIVATE}/algs/PLL-T`);
  const alg = page.getByLabel("My alg");
  await alg.fill("R U R' U'");
  await page.getByRole("button", { name: "Save alg" }).click();
  await expect(page.getByText(/Warning: .*breaks F2L/)).toBeVisible();
  await alg.fill("U R U R' U' R' F R2 U' R' U' R U R' F'");
  const wait2 = synced(page);
  await page.getByRole("button", { name: "Save alg" }).click();
  await expect(page.getByText("It solves this case")).toBeVisible();
  await wait2;

  // A second alg joins the first, and either can be picked.
  const algs = page.getByTestId("algs").getByRole("radio");
  await expect(algs).toHaveCount(2);
  await alg.fill("U2 R U R' U' R' F R2 U' R' U' R U R' F'");
  await page.getByRole("button", { name: "Save alg" }).click();
  await expect(algs).toHaveCount(3);
  await expect(page.getByLabel(/^U2 R U R'/)).toBeChecked();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Remove" }).last().click();
  await expect(algs).toHaveCount(2);
  await expect(algs.first()).toBeChecked(); // back to the default
  const wait3 = synced(page);
  await page.getByLabel(/^U R U R'/).check();
  await wait3;
  await page.waitForTimeout(1500);

  const other = await browser.newPage();
  await login(other);
  await expect(other.getByTestId("PLL-T")).toHaveAttribute("data-status", "green");
  await expect(other.getByTestId("PLL-T")).toContainText("U R U R'");
});

test("clicking a cube rotates it and the angle is kept everywhere", async ({ page, browser }) => {
  await login(page);
  const card = page.getByTestId("OLL-21");
  const cube = card.getByRole("button", { name: /Rotate/ });
  await expect(card).toContainText("R U2 R'");
  await cube.click();
  await cube.click();
  const wait = synced(page);
  await cube.click();
  await expect(cube).toHaveAttribute("data-turns", "3");
  await expect(card.getByText(/^R U2 R'/)).toBeVisible(); // the alg stays as written
  await expect(page).toHaveURL(/\/algs$/);
  await wait;
  await page.waitForTimeout(1500);
  const other = await browser.newPage();
  await login(other);
  await expect(other.getByTestId("OLL-21").getByRole("button", { name: /Rotate/ })).toHaveAttribute("data-turns", "3");
  await other.goto(`${PRIVATE}/algs/OLL-21`);
  const shown = other.getByTestId("angle-alg");
  await expect(shown).toHaveAttribute("data-turns", "3");
  await expect(shown).toHaveText(/^R U2/);
  await other.getByRole("button", { name: "Clockwise", exact: true }).click();
  await expect(shown).toHaveAttribute("data-turns", "0");
  await expect(shown).toHaveText(/^R U2/);
});

test("theme follows the system until it is switched", async ({ page }) => {
  const dark = () => page.locator("html.dark");
  await page.emulateMedia({ colorScheme: "dark" });
  await login(page);
  await expect(dark()).toHaveCount(1);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(dark()).toHaveCount(0);
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(dark()).toHaveCount(1);
  await page.reload();
  await expect(dark()).toHaveCount(1); // remembered
  await page.goto(`${PRIVATE}/settings`);
  await expect(page.getByRole("radio", { name: "dark" })).toBeChecked();
  await page.getByRole("radio", { name: "system" }).click();
  await expect(dark()).toHaveCount(0);
  for (const name of ["Library", "Train", "Timer", "Times", "Analysis", "Settings"])
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(page.locator("header").getByRole("link")).toHaveCount(6);
  expect((await page.locator("header").boundingBox())!.height).toBe(49);
});

test("library filters, sticky row and bulk selection", async ({ page }) => {
  await login(page);
  const cards = page.locator("main li");
  await expect(cards).toHaveCount(119);
  await page.getByRole("tab", { name: "PLL" }).click();
  await expect(cards).toHaveCount(21);
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByLabel("Search").fill("t");
  await page.getByLabel("Search").fill("");
  await page.getByRole("button", { name: "All groups" }).click();
  await page.getByRole("menuitemcheckbox", { name: "OLL: Dot" }).click();
  await page.keyboard.press("Escape");
  await expect(cards).toHaveCount(8);

  // Shift-click picks a range, and filters keep working on what was changed.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const edge = { position: { x: 4, y: 100 } };
  await page.getByTestId("OLL-1").click(edge);
  await page.getByTestId("OLL-3").click({ ...edge, modifiers: ["Shift"] });
  await expect(page.getByText("3 selected")).toBeVisible();
  await page.getByTestId("OLL-2").click(edge);
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(page.getByTestId("OLL-1")).toHaveAttribute("data-status", "white");
  const bar = page.getByRole("group", { name: "Selected cases" });
  const wait = synced(page);
  await bar.getByRole("button", { name: "Learned" }).click();
  await expect(page.getByText("2 cases → Learned")).toBeVisible();
  await expect(bar).toHaveCount(0);
  await wait;
  const toggles = page.getByRole("toolbar", { name: "Status filter" });
  await toggles.getByRole("button", { name: "Learned" }).click();
  await expect(cards).toHaveCount(2);
  await toggles.getByRole("button", { name: "Learning" }).click();
  await expect(cards).toHaveCount(2); // any of the two
  await toggles.getByRole("button", { name: "Learned" }).click();
  await expect(page.getByText("No cases match these filters.")).toBeVisible();
  await toggles.getByRole("button", { name: "Learning" }).click();
  await page.getByRole("button", { name: "OLL: Dot" }).click();
  await page.getByRole("menuitem", { name: "All groups" }).click();
  await expect(cards).toHaveCount(119);

  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(400);
  await expect(page.getByLabel("Search")).toBeInViewport();
  for (const [width, columns] of [[1280, 5], [1440, 5], [1920, 6], [1024, 4]]) {
    await page.setViewportSize({ width, height: 800 });
    const n = await page.locator("main ul").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(n).toBe(columns);
  }
});

test("case page: chips fill the editor and arrow keys move", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/algs/PLL-Aa`);
  await expect(page.getByTestId("seen")).toHaveText("Not seen in the trainer yet");
  const editor = page.getByLabel("Add my alg");
  const algs = page.getByTestId("algs").getByRole("radio");
  await expect(algs).toHaveCount(1);
  await page.getByRole("button", { name: /^Copy to editor: y2 x'/ }).click();
  await expect(editor).toHaveValue(/^y2 x' R2 D2/);
  await page.keyboard.press("ArrowRight"); // moves the cursor, not the page
  await expect(page).toHaveURL(/PLL-Aa$/);
  await page.keyboard.press("Enter");
  await expect(page.getByText("It solves this case")).toBeVisible();
  await expect(algs).toHaveCount(2);
  await expect(page.getByTestId("angle-alg")).toHaveText(/^y2 x'/);
  await page.getByRole("button", { name: "Reset to default" }).click();
  await expect(algs.first()).toBeChecked();
  await expect(algs).toHaveCount(2); // the other one is kept
  await page.getByRole("radio", { name: "Learning" }).click();
  await expect(page.getByText("Aa → Learning")).toBeVisible();

  await page.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/PLL-Ab$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ab");
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(/PLL-Aa$/);
  await expect(page.getByRole("radio", { name: "Learning" })).toBeChecked();
});

test("a save sends only what changed", async ({ page, browser }) => {
  await login(page);
  const at = (i: number) => new Date(Date.now() - (400 - i) * 60000).toISOString();
  const solves = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [
      `s${i}`,
      { caseId: "PLL-T", sessionId: "default", ms: 1000 + i, at: at(i) },
    ]),
  );
  await page.request.put(`${PRIVATE}/api/state`, { data: { version: 1, cases: {}, solves } });
  await page.reload();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const request = page.waitForRequest((r) => r.method() === "PUT");
  await page.getByTestId("PLL-T").click({ position: { x: 4, y: 4 } });
  const body = (await request).postData()!;
  expect(body.length).toBeLessThan(300);
  expect(Object.keys(JSON.parse(body).cases)).toEqual(["PLL-T"]);
  expect(JSON.parse(body).solves).toEqual({});
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // Two devices at once: each change lands, and the newest edit of one thing wins.
  const other = await browser.newPage();
  await login(other);
  await Promise.all([
    page.getByTestId("OLL-1").click({ position: { x: 4, y: 4 } }),
    other.getByTestId("OLL-2").click({ position: { x: 4, y: 4 } }),
  ]);
  for (const p of [page, other]) {
    await p.waitForTimeout(1800);
    await expect(p.getByText("Saved", { exact: true })).toBeVisible();
    await p.reload();
    await expect(p.getByText("Saved", { exact: true })).toBeVisible();
    for (const id of ["OLL-1", "OLL-2", "PLL-T"])
      await expect(p.getByTestId(id)).toHaveAttribute("data-status", "yellow");
  }
  const state = (await (await page.request.get(`${PRIVATE}/api/state`)).json()).state;
  expect(Object.keys(state.solves)).toHaveLength(300);
});

test("csTimer sessions can be imported, once", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/settings`);
  const at = Math.floor(Date.now() / 1000) - 5000;
  const solves = Array.from({ length: 37 }, (_, i) => [[i === 5 ? -1 : 0, 20000 + i * 100], "R U F", "", at + i]);
  const data = {
    session1: solves,
    session2: [[[0, 3000], "R", "", at]],
    properties: { sessionData: JSON.stringify({ 1: { name: "11.29 333" }, 2: { name: "cross" } }) },
  };
  const upload = (body: string) =>
    page.getByLabel("Import from csTimer").setInputFiles({
      name: "cstimer.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(body),
    });
  await upload("nonsense");
  await expect(page.getByText("That file is not a csTimer export.")).toBeVisible();
  await upload(JSON.stringify(data));
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("csTimer 11.29 333");
  await dialog.getByLabel("What csTimer cross holds").selectOption("Cross");
  await expect(dialog.getByTestId("cs-summary")).toHaveText("38 new solves");
  const wait = synced(page);
  await dialog.getByRole("button", { name: "Add 38 solves" }).click();
  await expect(page.getByText("Added 38 solves in 2 sessions.")).toBeVisible();
  await wait;
  await upload(JSON.stringify(data));
  await expect(dialog.getByTestId("cs-summary")).toHaveText("0 new solves, 38 already here");
  await expect(dialog.getByRole("button", { name: "Add 0 solves" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`${PRIVATE}/times`);
  await page.getByLabel("Session", { exact: true }).selectOption("csTimer 11.29 333");
  await page.getByRole("combobox", { name: "Kind of solve" }).selectOption("Full solve");
  await expect(page.getByTestId("total-Solves")).toHaveText("36 / 37");
  await expect(page.getByTestId("stat-single")).toContainText("20.00");
});

test("the box switches status, except the cube and the edit link", async ({ page }) => {
  await login(page);
  const card = page.getByTestId("OLL-5");
  await expect(card.getByText(/Don't know|Learning|Learned/)).toHaveCount(0);
  await card.click({ position: { x: 4, y: 4 } }); // the edge of the box
  await expect(card).toHaveAttribute("data-status", "yellow");
  await expect(page.getByText("OLL 5 → Learning")).toBeVisible();
  await card.getByText("OLL 5", { exact: true }).click();
  await expect(card).toHaveAttribute("data-status", "green");
  await card.getByRole("button", { name: /Rotate/ }).click();
  await expect(card).toHaveAttribute("data-status", "green");
  await card.getByRole("button", { name: /Change status/ }).focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("data-status", "white");
  await card.getByRole("link").click();
  await expect(page).toHaveURL(/\/algs\/OLL-5$/);
  await expect(page.getByRole("radio", { name: "Don't know" })).toBeChecked();
});

test("trainer filters, shortcuts, pace and saved settings", async ({ page }) => {
  test.slow();
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByTestId("matching")).toHaveText("78 cases match");
    await sheet.getByRole("tab", { name: "PLL" }).click();
    await expect(sheet.getByTestId("matching")).toHaveText("21 cases match");
  });
  const progress = page.getByTestId("progress");
  const stage = page.getByTestId("stage");
  const seen = new Set<string>();
  for (let i = 1; i <= 21; i++) {
    await expect(progress).toHaveText(`${i} / 21`);
    seen.add((await stage.getAttribute("data-case"))!);
    if (i % 2) await page.keyboard.press("Space");
    else await stage.click();
  }
  expect(seen.size).toBe(21);
  await expect(page.getByTestId("summary")).toContainText("21 cases seen");
  await page.keyboard.press("Space");
  await expect(progress).toHaveText("1 / 21");

  // The shortcut hint shows once.
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByTestId("hint")).toHaveCount(0);
  await page.reload();
  await expect(stage).toBeVisible();
  await expect(page.getByTestId("hint")).toHaveCount(0);

  await expect(page.getByTestId("alg")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Learned" })).toHaveCount(0);
  await page.keyboard.press("a");
  await expect(page.getByTestId("alg")).toBeVisible();
  await page.keyboard.press("2");
  await expect(page.getByRole("button", { name: "Learning" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("alg")).toHaveCount(0); // hides on the next case

  await inSettings(page, async (sheet) => {
    const auto = sheet.getByRole("switch", { name: "Automatic" });
    await expect(auto).not.toBeChecked();
    // Timing each case by hand, the session shows in place of the speed.
    const slider = sheet.getByRole("slider", { name: "Seconds per case" });
    await expect(slider).toHaveCount(0);
    await expect(sheet.getByRole("combobox", { name: "Session" })).toBeVisible();
    await auto.click();
    const box = (await slider.locator("xpath=ancestor::*[@data-slot='slider']").boundingBox())!;
    expect(box.height).toBeGreaterThan(box.width * 3); // upright
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(sheet.getByText("1 s per case")).toBeVisible();
    await expect(sheet.getByText("60 cases per 60 s")).toBeVisible();
    await expect(auto).toBeChecked();
  });
  const start = await progress.textContent();
  await page.waitForTimeout(1500);
  expect(await progress.textContent()).toBe(start); // waits for Start
  await page.keyboard.press("s");
  await expect(page.getByTestId("countdown")).toBeVisible();
  await expect(progress).not.toHaveText(start!, { timeout: 4000 });
  await page.keyboard.press("p");
  const frozen = await progress.textContent();
  await page.waitForTimeout(1800);
  expect(await progress.textContent()).toBe(frozen);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("countdown")).toHaveCount(0);

  const wait = synced(page);
  await inSettings(page, async (sheet) => {
    await sheet.getByRole("slider", { name: "Cases per 60 seconds" }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("PageDown"); // 60 to 20
    await expect(sheet.getByText("3 s per case")).toBeVisible();
  });
  await wait;
  await page.waitForTimeout(1500);
  await page.reload();
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByText("3 s per case")).toBeVisible();
    for (const name of ["Don't know", "Learned"]) await sheet.getByRole("button", { name }).click();
    await expect(sheet.getByTestId("matching")).toHaveText("1 case matches");
    await sheet.getByRole("button", { name: "Learning" }).click();
    await expect(sheet.getByTestId("matching")).toHaveText("0 cases match");
    await expect(sheet.getByRole("button", { name: "Start" })).toBeDisabled();
  });
  await expect(page.getByText("No cases match these settings.")).toBeVisible();
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Learning" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(progress).toHaveText("1 / 1");
  await expect(page.locator("header")).toBeHidden();

  // Seen counts reach the case page.
  await page.keyboard.press("Space");
  const id = await stage.getAttribute("data-case");
  await page.goto(`${PRIVATE}/algs/${id}`);
  await expect(page.getByTestId("seen")).toContainText(/Seen \d+ times? in the trainer, last on/);
});

async function solveOnce(page: Page, ms: number) {
  const timer = page.getByTestId("timer");
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
  await page.waitForTimeout(ms);
  await page.keyboard.press("a"); // any key stops, and must not also reveal the alg
  await expect(page.getByTestId("alg")).toHaveCount(0);
}

test("solve times, sessions, sorting and a second device", async ({ page, browser }) => {
  test.slow();
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await page.getByRole("button", { name: "Got it" }).click();
  const panel = page.getByRole("dialog", { name: "Trainer settings" });
  const last = panel.getByTestId("last-solve");
  await inSettings(page, (sheet) => sheet.getByRole("switch", { name: "Solve timer" }).click());
  const progress = page.getByTestId("progress");
  await expect(progress).toHaveText("1 / 78");

  // A quick tap does not start. Esc records a DNF, with the running clock hidden.
  await page.keyboard.press("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  const timer = page.getByTestId("timer");
  await expect(timer).toContainText(/\d\.\d\d/);
  await page.keyboard.press("Escape");
  await expect(timer).toContainText(/DNF\(\d/);
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await inSettings(page, async (sheet) => {
    await expect(last).toContainText(/Last: DNF\(\d/);
    await sheet.getByRole("switch", { name: "Show time while solving" }).click();
  });
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toContainText("Solving");
  await expect(timer).not.toContainText(/\d\.\d\d/);
  await page.keyboard.press("Space");
  await expect(timer).toContainText(/\d\.\d\d/);
  page.on("dialog", (d) => void d.accept(d.type() === "prompt" ? "Evening" : undefined));
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await inSettings(page, async () => {
    for (let i = 0; i < 2; i++) await last.getByRole("button", { name: "Delete" }).click();
    await expect(last).toHaveCount(0);
  });
  await expect(progress).toHaveText("3 / 78");

  await solveOnce(page, 900);
  await expect(progress).toHaveText("4 / 78");
  await solveOnce(page, 100);
  for (let i = 0; i < 3; i++) await solveOnce(page, 400);
  await inSettings(page, async (sheet) => {
    await last.getByRole("button", { name: "+2" }).click();
    await expect(last).toContainText(/Last: 2\.\d\d\+/);
    // A new session starts empty; this solve uses the mouse.
    await sheet.getByRole("button", { name: "New session" }).click();
    await expect(sheet.getByLabel("Session", { exact: true })).toHaveValue(/.+/);
    await expect(last).toHaveCount(0);
  });
  await timer.hover();
  await page.mouse.down();
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.mouse.up();
  await expect(timer).toHaveAttribute("data-phase", "running");
  const wait = synced(page);
  await page.getByTestId("timer-stop").click();
  await wait;
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1500);

  const other = await browser.newPage();
  other.on("dialog", (d) => void d.accept());
  await login(other);
  await other.goto(`${PRIVATE}/times`);
  await expect(other.getByTestId("total-Solves")).toHaveText("1");
  const session = other.getByLabel("Session", { exact: true });
  await session.selectOption("All sessions");
  await expect(other.getByTestId("total-Solves")).toHaveText("6");
  await session.selectOption("Session 1");
  await expect(other.getByTestId("total-Solves")).toHaveText("5");
  await expect(other.getByTestId("stat-ao5")).not.toContainText("-");

  const times = async () =>
    (await other.locator("tbody tr td:nth-child(2) strong").allTextContents()).map(parseFloat);
  await other.getByLabel("Sort by").selectOption("Time");
  const up = await times();
  expect(up).toEqual([...up].sort((a, b) => a - b));
  await other.getByRole("button", { name: "Lowest first" }).click();
  expect(await times()).toEqual([...up].reverse());

  await other.getByRole("button", { name: "By session" }).click();
  const rows = other.getByRole("table", { name: "Sessions" }).locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Evening" })).toHaveCount(1);
  await other.getByRole("button", { name: "By case" }).click();
  await other.getByLabel("Sort by").selectOption("Best average");
  await other.getByRole("table", { name: "Cases" }).getByRole("button", { name: /Change status/ }).first().click();
  await expect(other.getByRole("table", { name: "Cases" })).toContainText("Learning");

  await other.getByRole("group", { name: "View" }).getByRole("button", { name: "Solves" }).click();
  const gone = synced(other);
  await other.getByRole("button", { name: "Delete", exact: true }).first().click();
  await expect(other.getByTestId("total-Solves")).toHaveText("4");
  await gone;
  await page.goto(`${PRIVATE}/times`);
  await page.getByLabel("Session", { exact: true }).selectOption("All sessions");
  await expect(page.getByTestId("total-Solves")).toHaveText("5");
  await page.locator("tbody a").first().click();
  await expect(page.getByTestId("log")).toContainText(/1 solves, best \d/);
});

test("trainer shows only the cube, and nothing scrolls", async ({ page }) => {
  test.slow();
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  const stage = page.getByTestId("stage");
  await expect(stage).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();
  const nav = page.locator("header");
  const timer = page.getByTestId("timer");
  // Only the counter and the gear, apart from the cube.
  await expect(page.locator("main button:visible")).toHaveCount(1);
  // "Trainer" is the heading for screen readers. The clock times the case without being held.
  const words = (await page.locator("main").innerText()).split(/\n+/).filter(Boolean);
  expect(words).toEqual(["Trainer", "1 / 78", expect.stringMatching(/^\d+\.\d\d$/), "Space or click: stop and next case"]);

  const fits = async (what: string, share: number) => {
    for (const [width, height] of [[1280, 580], [1366, 620], [1440, 709], [1920, 950]]) {
      await page.setViewportSize({ width, height });
      const problems = await page.evaluate((share) => {
        const out: string[] = [];
        const root = document.documentElement;
        if (root.scrollHeight > root.clientHeight) out.push(`page ${root.scrollHeight}`);
        if (root.scrollWidth > root.clientWidth) out.push(`wide ${root.scrollWidth}`);
        for (const el of document.querySelectorAll("main button, main p, [role=dialog] *")) {
          const r = el.getBoundingClientRect();
          if (r.width > 1 && (r.bottom > root.clientHeight + 1 || r.right > root.clientWidth + 1))
            out.push(`${el.tagName} ${el.textContent?.slice(0, 30)} ${Math.round(r.bottom)}`);
        }
        const cube = document.querySelector("[data-testid=stage]")!.getBoundingClientRect();
        if (cube.height < root.clientHeight * share) out.push(`cube ${Math.round(cube.height)}`);
        if (Math.abs(cube.x + cube.width / 2 - root.clientWidth / 2) > 1) out.push("off center");
        return out;
      }, share);
      expect(problems, `${what} at ${width}x${height}`).toEqual([]);
    }
  };
  await fits("flashing", 0.8);
  await page.keyboard.press("a");
  await fits("alg shown", 0.8);
  await page.keyboard.press("a");
  await page.keyboard.press("g");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await fits("settings", 0.8);
  await page.getByRole("switch", { name: "Solve timer" }).click();
  await fits("settings with the timer", 0.5);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await fits("timer", 0.5);

  // A running solve hides the rest without moving anything.
  const before = await timer.boundingBox();
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  for (const part of [nav, page.getByTestId("progress")]) await expect(part).toBeHidden();
  expect(await timer.boundingBox()).toEqual(before);
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(nav).toBeVisible();

  // Started, the navigation stays hidden between solves too.
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.press("s");
  await expect(nav).toBeHidden();
  await fits("started", 0.5);
  await page.keyboard.press("Escape");
  await expect(nav).toBeVisible();
  await page.keyboard.press("s");
  await expect(nav).toBeHidden();
  await page.goBack();
  await expect(nav).toBeVisible(); // leaving brings it back
});

test("honest green, round summary, review and blocked practice", async ({ page }) => {
  await login(page);
  for (const id of ["OLL-1", "OLL-2", "OLL-3"])
    await page.getByTestId(id).click({ position: { x: 4, y: 4 } }); // learning
  await page.goto(`${PRIVATE}/train`);
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByText("Mixed practice feels harder but sticks better.")).toBeVisible();
    await sheet.getByRole("button", { name: "Review (3)" }).click();
    await expect(sheet.getByTestId("matching")).toHaveText("3 cases match");
  });
  const progress = page.getByTestId("progress");
  const stage = page.getByTestId("stage");
  const anyway = page.getByRole("button", { name: "Mark green anyway?" });
  await expect(progress).toHaveText("1 / 3");

  // First showing: green needs a second press. Moving on forgets the question.
  await page.keyboard.press("3");
  await expect(anyway).toBeVisible();
  await page.keyboard.press("Space");
  await expect(anyway).toHaveCount(0);
  await page.keyboard.press("3");
  await anyway.click();
  await expect(page.getByText(/→ Learned/)).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("2"); // a step back, so this one starts over
  const steppedBack = await stage.getAttribute("data-case");
  await page.keyboard.press("Space");
  const summary = page.getByTestId("summary");
  await expect(summary).toContainText("3 cases seen");
  await expect(summary).toContainText("1 marked Learned");
  await expect(summary).toContainText("1 marked Learning");
  await expect(summary).toContainText("0 marked Don't know");
  // The whole round is timed as well.
  const roundTime = page.getByTestId("round-time");
  await expect(roundTime).toContainText(/^\d+\.\d\d/);
  await expect(roundTime).toContainText("First round of 3 in this session");
  await page.getByRole("button", { name: "Next round" }).click();

  // By the third showing in a row it is simply green.
  for (let round = 2; round <= 3; round++) {
    for (let i = 1; i <= 3; i++) {
      await expect(progress).toHaveText(`${i} / 3`);
      const id = await stage.getAttribute("data-case");
      if (round === 3 && id !== steppedBack) {
        await page.keyboard.press("3");
        await expect(anyway).toHaveCount(0);
      }
      await page.keyboard.press("Space");
    }
    await expect(summary).toBeVisible();
    await expect(roundTime).toContainText(`${round} rounds of 3 in this session`);
    await page.keyboard.press("Space");
  }

  await inSettings(page, async (sheet) => {
    await sheet.getByRole("button", { name: "Use filters again" }).click();
    await sheet.getByRole("tab", { name: "PLL" }).click();
    await sheet.getByRole("switch", { name: "Blocked by group" }).click();
  });
  await expect(progress).toHaveText("1 / 21");

  // Rounds are their own kind of time, compared only with rounds of the same size.
  await page.goto(`${PRIVATE}/times`);
  await page.getByRole("combobox", { name: "Kind of solve" }).selectOption("round");
  await expect(page.getByRole("combobox", { name: "Round size" })).toHaveValue("3");
  await expect(page.getByTestId("total-Solves")).toHaveText("3");
  await expect(page.getByRole("table", { name: "Solves" })).toContainText("Cases");
  await page.getByRole("button", { name: "By session" }).click();
  await expect(page.getByRole("table", { name: "Sessions" })).toContainText("Session 1");
});

test("recognition and execution are timed apart, with the case hidden before", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await page.getByRole("button", { name: "Got it" }).click();
  await inSettings(page, async (sheet) => {
    await sheet.getByRole("switch", { name: "Solve timer" }).click();
    await sheet.getByRole("switch", { name: "Split recognition" }).click();
  });
  const stage = page.getByTestId("stage");
  const cube = stage.getByRole("img", { includeHidden: true });
  const timer = page.getByTestId("timer");
  for (let i = 0; i < 2; i++) {
    await expect(stage).toHaveAttribute("data-covered", "true");
    await expect(cube).toBeHidden();
    await expect(timer).toHaveAttribute("data-phase", "idle");
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await expect(cube).toBeHidden(); // not even while holding
    await page.keyboard.up("Space");
    await expect(cube).toBeVisible();
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
    await expect(page.getByTestId("stages").locator("[aria-current=step]")).toHaveText("Execution");
    await page.waitForTimeout(200);
    await page.keyboard.press("Space");
  }
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByTestId("last-splits")).toHaveText(/^Recognition 0\.\d\d, Execution 0\.\d\d$/);
  });
  await page.goto(`${PRIVATE}/times`);
  await expect(page.getByTestId("stage-stats")).toContainText("Stages, from 2 solves");
  await page.getByRole("button", { name: "By case" }).click();
  await page.getByLabel("Sort by").selectOption("Recognition");
  await expect(page.getByRole("table", { name: "Cases" })).toContainText(/0\.\d\d/);
});

test("smart practice picks without repeats and says why", async ({ page }) => {
  await login(page);
  await page.getByTestId("PLL-T").click({ position: { x: 4, y: 4 } });
  await page.goto(`${PRIVATE}/train`);
  await inSettings(page, (sheet) => sheet.getByRole("switch", { name: "Smart practice" }).click());
  const progress = page.getByTestId("progress");
  const stage = page.getByTestId("stage");
  await expect(progress).toHaveText("Case 1");
  let last = "";
  for (let i = 2; i < 25; i++) {
    const id = (await stage.getAttribute("data-case"))!;
    expect(id).not.toBe(last);
    last = id;
    await page.keyboard.press("Space");
    await expect(progress).toHaveText(`Case ${i}`);
  }
  await inSettings(page, async (sheet) => {
    for (const name of ["Don't know", "Learned"]) await sheet.getByRole("button", { name }).click();
  });
  await expect(stage).toHaveAttribute("data-case", "PLL-T");
  await page.keyboard.press("a");
  await expect(page.getByTestId("reveal")).toContainText("picked because: not timed yet");
  await inSettings(page, (sheet) => sheet.getByRole("switch", { name: "Smart practice" }).click());
  await expect(progress).toHaveText("1 / 1");
});

test("weak cases can be practised", async ({ page }) => {
  await login(page);
  const at = new Date().toISOString();
  const solves = Object.fromEntries(
    ["PLL-T", "PLL-E", "PLL-F"].flatMap((caseId, c) =>
      [0, 1, 2].map((i) => [`s${c}${i}`, { caseId, sessionId: "default", ms: c === 1 ? 5000 : 1000, at }]),
    ),
  );
  const put = await page.request.put(`${PRIVATE}/api/state`, {
    data: { version: 1, cases: {}, solves },
  });
  expect(put.ok()).toBe(true);
  await page.goto(`${PRIVATE}/times`);
  await page.getByRole("button", { name: "Weak cases" }).click();
  await expect(page.getByTestId("weak").getByRole("listitem")).toHaveCount(1);
  await expect(page.getByTestId("weak")).toContainText(/PLL E.*slow: 5\.0 s/);
  await page.getByRole("button", { name: "Practise these" }).click();
  await expect(page.getByTestId("stage")).toHaveAttribute("data-case", "PLL-E");
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByTestId("only")).toContainText("Practising 1 picked cases");
    await sheet.getByRole("button", { name: "Use filters again" }).click();
  });
  await expect(page.getByTestId("progress")).toHaveText("1 / 78");
});

test("progress graph", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  const ms = [4000, 3500, 3800, 3000, 4200, 3300, 2900, 3600, 3100, 2700, 3400, 2500];
  const solves = Object.fromEntries(
    ms.map((t, i) => [
      `s${String(i).padStart(2, "0")}`,
      {
        caseId: "PLL-T",
        sessionId: "default",
        ms: t,
        at: new Date(Date.now() - (20 - i) * 3600000).toISOString(),
        ...(i === 4 ? { penalty: "DNF" } : {}),
      },
    ]),
  );
  await page.request.put(`${PRIVATE}/api/state`, { data: { version: 1, cases: {}, solves } });
  await page.goto(`${PRIVATE}/times`);
  await page.getByRole("button", { name: "Graph" }).click();
  const chart = page.getByTestId("chart");
  await expect(chart.locator("[data-best]")).toHaveCount(6);
  await chart.locator("svg[role=img]").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("chart-tip")).toContainText("2.50");
  await expect(page.getByTestId("chart-tip")).toContainText("Personal best");
  await chart.locator("svg[role=img]").hover({ position: { x: 60, y: 100 } });
  await expect(page.getByTestId("chart-tip")).toContainText("Solve 1,");
  await page.goto(`${PRIVATE}/algs/PLL-T`);
  await expect(page.getByTestId("chart")).toBeVisible();
  expect(errors).toEqual([]);
});

test("kinds of solve are kept apart on the times page", async ({ page }) => {
  await login(page);
  const at = (i: number) => new Date(Date.now() - (9 - i) * 60000).toISOString();
  const base = { sessionId: "default" };
  await page.request.put(`${PRIVATE}/api/state`, {
    data: {
      version: 1,
      cases: {},
      solves: {
        a: { ...base, caseId: "PLL-T", ms: 1000, at: at(1) },
        b: { ...base, caseId: "", mode: "cross", ms: 2000, at: at(2), scramble: "R U F" },
        c: { ...base, caseId: "", mode: "333", ms: 15000, at: at(3), scramble: "R U2 F'" },
        d: { ...base, caseId: "", mode: "333", ms: 14000, at: at(4), scramble: "L D2" },
      },
    },
  });
  await page.goto(`${PRIVATE}/times`);
  const total = page.getByTestId("total-Solves");
  const kind = page.getByRole("combobox", { name: "Kind of solve" });
  await expect(kind).toHaveValue("333");
  await expect(total).toHaveText("2");
  await expect(page.getByTestId("stat-single")).toContainText("14.00");
  await expect(page.getByRole("table", { name: "Solves" })).toContainText("R U2 F'");
  await expect(page.getByRole("button", { name: "By case" })).toHaveCount(0);
  await kind.selectOption("Cross");
  await expect(total).toHaveText("1");
  await kind.selectOption("Trainer cases");
  await expect(total).toHaveText("1");
  await expect(page.getByRole("button", { name: "By case" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Solves" })).toContainText("PLL T");
});

test("solves timed as the wrong kind move to the right one, and back", async ({ page }) => {
  await login(page);
  const at = (i: number) => new Date(Date.now() - (9 - i) * 60000).toISOString();
  const cross = (ms: number, i: number) => ({ sessionId: "default", caseId: "", mode: "cross", ms, at: at(i), scramble: "R U F" });
  await page.request.put(`${PRIVATE}/api/state`, {
    data: {
      version: 1,
      cases: {},
      solves: {
        a: { sessionId: "default", caseId: "", mode: "333", ms: 15000, at: at(0), splits: [2000, 7000, 3000, 3000] },
        b: cross(2000, 1),
        c: cross(16000, 2),
        d: cross(17000, 3),
        e: cross(18000, 4),
      },
    },
  });
  await page.goto(`${PRIVATE}/times`);
  const total = page.getByTestId("total-Solves");
  const kind = page.getByRole("combobox", { name: "Kind of solve" });
  await kind.selectOption("Cross");
  await expect(total).toHaveText("4");

  // The newest three were full solves. Newest is first, so pick it and shift-click the third.
  await page.getByRole("button", { name: "Select" }).click();
  const bar = page.getByTestId("move-bar");
  await expect(bar.getByRole("button", { name: "Move to Full solve" })).toBeDisabled();
  await expect(bar.getByRole("button", { name: "Move to Cross", exact: true })).toHaveCount(0); // already that
  await page.getByRole("checkbox", { name: "Select solve 4," }).click();
  await page.getByRole("checkbox", { name: "Select solve 2," }).click({ modifiers: ["Shift"] });
  await expect(bar).toContainText("3 selected");
  const saved = synced(page);
  await bar.getByRole("button", { name: "Move to Full solve" }).click();
  await saved;
  await expect(page.getByText("Moved 3 solves to Full solve")).toBeVisible();
  await expect(total).toHaveText("1");
  await expect(page.getByRole("button", { name: "Stop selecting" })).toHaveCount(0);

  // They count as full solves now, on this device and after a reload.
  await page.reload();
  await kind.selectOption("Full solve");
  await expect(total).toHaveText("4");
  await expect(page.getByTestId("stat-single")).toContainText("15.00");
  // Only the solve timed in stages has stage times.
  await expect(page.getByTestId("stage-stats")).toContainText("Stages, from 1 solve");

  // Undo puts them back.
  await page.getByRole("button", { name: "Select" }).click();
  await page.getByRole("checkbox", { name: "Select all 4" }).click();
  await page.getByTestId("move-bar").getByRole("button", { name: "Move to Cross", exact: true }).click();
  await expect(total).toHaveText("0");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(total).toHaveText("4");
  await expect(page.getByTestId("stage-stats")).toContainText("Stages, from 1 solve");

  // A time moved to OLL has no case, since a full scramble does not decide one.
  await kind.selectOption("Cross");
  await page.getByRole("button", { name: "Select" }).click();
  await page.getByRole("checkbox", { name: "Select solve 1," }).click();
  await page.getByTestId("move-bar").getByRole("button", { name: "Move to OLL" }).click();
  await kind.selectOption("OLL");
  await expect(total).toHaveText("1");
  await expect(page.getByRole("table", { name: "Solves" })).toContainText("Not known");
  await page.getByRole("combobox", { name: "Cases" }).selectOption("OLL");
  await expect(total).toHaveText("0"); // not counted under any one case
  await page.getByRole("combobox", { name: "Cases" }).selectOption("all");
  await page.getByRole("button", { name: "By case" }).click();
  await expect(page.getByRole("table", { name: "Cases" }).locator("tbody tr")).toHaveCount(0);
});

test("trainer drills cannot be moved", async ({ page }) => {
  await login(page);
  await page.request.put(`${PRIVATE}/api/state`, {
    data: { version: 1, cases: {}, solves: { a: { sessionId: "default", caseId: "PLL-T", ms: 1000, at: new Date().toISOString() } } },
  });
  await page.goto(`${PRIVATE}/times`);
  await expect(page.getByTestId("total-Solves")).toHaveText("1");
  await expect(page.getByRole("button", { name: "Select" })).toHaveCount(0);
});

async function timeScramble(page: Page) {
  const timer = page.getByTestId("timer");
  await expect(page.getByTestId("scramble")).toHaveAttribute("data-ready", "true", { timeout: 15000 });
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(timer).toHaveAttribute("data-phase", "running");
}

test("timer page scrambles and records each kind of solve", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await page.getByRole("link", { name: "Timer" }).click();
  const scramble = page.getByTestId("scramble");
  const ready = () => expect(scramble).toHaveAttribute("data-ready", "true", { timeout: 15000 });
  for (const name of ["Full solve", "Cross", "Cross + first pair", "OLL", "PLL"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await ready();
    const text = (await scramble.textContent())!;
    expect(text, name).toMatch(/^([UDLRFB][2']? ?){5,}$/);
    await page.getByRole("button", { name: "New scramble" }).click();
    await expect(scramble).not.toHaveText(text);
    await ready();
    const used = (await scramble.textContent())!;
    await timeScramble(page);
    await page.waitForTimeout(100);
    await page.keyboard.press("Enter"); // one press stops every kind of solve by default
    await expect(page.getByTestId("last-solve")).toContainText("Last: 0.");
    await expect(scramble).not.toHaveText(used); // a fresh one for the next solve
    await ready();
  }
  // The last was a PLL, so it knows its case.
  await page.getByRole("button", { name: "Scramble settings" }).click();
  await page.getByLabel("Learned", { exact: true }).uncheck();
  await page.getByLabel("Learning", { exact: true }).uncheck();
  await page.getByLabel("Don't know", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(scramble).toHaveText("No cases match these settings.");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");

  await page.getByRole("link", { name: "Times", exact: true }).click();
  const kind = page.getByRole("combobox", { name: "Kind of solve" });
  await expect(kind).toHaveValue("pll");
  for (const m of ["333", "cross", "pair", "oll", "pll"]) {
    await kind.selectOption(m);
    await expect(page.getByTestId("total-Solves")).toHaveText("1");
  }
  await expect(page.locator("tbody a").first()).toHaveText(/^PLL /);
  expect(errors).toEqual([]);
});

test("timer page: big time, scramble on top, session on the left", async ({ page }) => {
  test.slow();
  await login(page);
  // Enough times to fill the list, the slowest last.
  const solves = Object.fromEntries(
    Array.from({ length: 37 }, (_, i) => [
      `s${String(i).padStart(2, "0")}`,
      {
        caseId: "",
        mode: "333",
        sessionId: "default",
        ms: i === 36 ? 746730 : i === 30 ? 14900 : 22000 + i * 100,
        at: new Date(Date.now() - (40 - i) * 60000).toISOString(),
        scramble: "R U R' U'",
      },
    ]),
  );
  await page.request.put(`${PRIVATE}/api/state`, { data: { version: 1, cases: {}, solves } });
  await page.goto(`${PRIVATE}/timer`);
  const text = page.getByTestId("timer-text");
  const list = page.getByTestId("session-list");
  await expect(text).toHaveText("12:26.73");
  await expect(page.getByTestId("change")).toContainText("(+12:");
  await expect(page.getByTestId("scramble")).toHaveAttribute("data-ready", "true", { timeout: 15000 });
  await expect(list.locator("tbody tr")).toHaveCount(37);
  await expect(list.locator("tbody tr").first()).toContainText("37");

  for (const mode of ["Full solve", "PLL"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await expect(page.getByTestId("scramble")).toHaveAttribute("data-ready", "true", { timeout: 15000 });
    for (const [width, height] of [[1280, 580], [1366, 620], [1440, 709], [1920, 950]]) {
      await page.setViewportSize({ width, height });
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const root = document.documentElement;
        const box = (id: string) => document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
        if (root.scrollHeight > root.clientHeight) out.push(`page ${root.scrollHeight}`);
        if (root.scrollWidth > root.clientWidth) out.push(`wide ${root.scrollWidth}`);
        const scrolls = document.querySelector("[data-testid=session-list]")!;
        for (const el of document.querySelectorAll("main button, main input, main label, main p, main span")) {
          if (scrolls.contains(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.width && (r.bottom > root.clientHeight + 1 || r.right > root.clientWidth + 1 || r.left < 0))
            out.push(`${el.tagName} ${el.textContent?.slice(0, 30)} ${Math.round(r.bottom)}`);
        }
        const [time, bar, side, actions] = ["timer-text", "scramble-bar", "left-panel", "timer"].map(box);
        if (time.height < 90) out.push(`small time ${Math.round(time.height)}`);
        if (time.top < bar.bottom) out.push("time over scramble");
        if (side.right > bar.left) out.push("session is not on the left");
        if (time.bottom > actions.bottom + 1) out.push("time spills out");
        return out;
      });
      expect(problems, `${mode} at ${width}x${height}`).toEqual([]);
    }
  }
  await page.getByRole("button", { name: "Full solve", exact: true }).click();

  // A solve leaves only the clock, and one press ends it.
  await timeScramble(page);
  for (const id of ["left-panel", "scramble-bar"]) await expect(page.getByTestId(id)).toBeHidden();
  await expect(page.locator("header")).toBeHidden();
  for (const [width, height] of [[1920, 950], [1280, 580]]) {
    await page.setViewportSize({ width, height });
    const clock = (await page.getByTestId("timer").boundingBox())!;
    expect(clock).toEqual({ x: 0, y: 0, width, height });
    const digits = (await text.boundingBox())!;
    expect(Math.abs(digits.x + digits.width / 2 - width / 2)).toBeLessThan(2);
    expect(Math.abs(digits.y + digits.height / 2 - height / 2)).toBeLessThan(2);
    // Nothing but the clock.
    expect((await page.getByTestId("timer").innerText()).trim()).toMatch(/^[\d:.]+$/);
  }
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("left-panel")).toBeVisible();
  expect((await page.getByTestId("timer").boundingBox())!.x).toBeGreaterThan(200); // back in place
  await expect(list.locator("tbody tr")).toHaveCount(38);
  await expect(page.getByTestId("change")).toContainText("(-12:");

  // Clicking a time in the list opens its details.
  await list.getByRole("button", { name: "14.90" }).click();
  await expect(list).toContainText("R U R' U'");
  await list.getByRole("button", { name: "+2" }).click();
  await expect(list.getByRole("button", { name: "16.90+" })).toBeVisible();
});

test("inspection before a solve, with a penalty for starting late", async ({ page }) => {
  test.slow();
  await login(page);
  await page.goto(`${PRIVATE}/timer`);
  await page.getByLabel("15 second inspection").check();
  const timer = page.getByTestId("timer");
  const text = page.getByTestId("timer-text");
  const phase = (p: string) => expect(timer).toHaveAttribute("data-phase", p);
  await expect(page.getByTestId("scramble")).toHaveAttribute("data-ready", "true", { timeout: 15000 });

  await page.keyboard.press("Space");
  await phase("inspecting");
  await expect(text).toHaveText(/^1[45]$/);
  await expect(page.getByTestId("left-panel")).toBeHidden();
  await page.keyboard.press("Escape");
  await phase("idle");
  await expect(page.getByTestId("left-panel")).toBeVisible();

  await page.keyboard.press("Space");
  await phase("inspecting");
  await page.keyboard.press("Space"); // too short to start
  await phase("inspecting");
  await page.keyboard.down("Space");
  await phase("ready");
  await expect(text).toHaveText(/^1\d$/); // still counting
  await page.keyboard.up("Space");
  await phase("running");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("last-solve")).toContainText(/Last: 0\.\d\d$|Last: 0\.\d\d\D/);
  await expect(text).not.toContainText("+");

  await expect(page.getByTestId("scramble")).toHaveAttribute("data-ready", "true", { timeout: 15000 });
  await phase("idle");
  await page.keyboard.press("Space");
  await expect(text).toHaveText("+2", { timeout: 17000 });
  await page.keyboard.down("Space");
  await phase("ready");
  await page.keyboard.up("Space");
  await phase("running");
  await page.keyboard.press("Space");
  await expect(text).toHaveText(/^2\.\d\d\+$/);
  // Not for OLL and PLL, where seeing the case is the point.
  await page.getByRole("button", { name: "PLL", exact: true }).click();
  await expect(page.getByLabel("15 second inspection")).toHaveCount(0);
});

test("each press in a full solve ends a stage", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/timer`);
  const timer = page.getByTestId("timer");
  const splits = page.getByTestId("last-splits");
  await expect(page.getByLabel(/^Time each stage/)).not.toBeChecked();
  await page.getByLabel(/^Time each stage/).check();
  await timeScramble(page);
  const current = page.getByTestId("stages").locator("[aria-current=step]");
  for (const [i, name] of ["Cross", "F2L", "OLL", "PLL"].entries()) {
    await expect(current).toHaveText(name);
    await expect(timer).toHaveAttribute("data-phase", "running");
    await page.waitForTimeout(200);
    // Both clicks and keys work.
    if (i % 2) await page.keyboard.press("Space");
    else await page.getByTestId("timer-stop").click();
  }
  await expect(timer).not.toHaveAttribute("data-phase", "running");
  await expect(splits).toHaveText(/^Cross 0\.\d\d, F2L 0\.\d\d, OLL 0\.\d\d, PLL 0\.\d\d$/);

  // A DNF keeps the stages that were finished.
  await timeScramble(page);
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("last-solve")).toContainText("Last: DNF(");
  await expect(splits).toHaveText(/^Cross 0\.\d\d$/);

  // Hidden time shows only which stage it is.
  await page.getByLabel("Show time while solving").uncheck();
  await timeScramble(page);
  await expect(timer).not.toContainText(/\d\.\d\d/);
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("stages")).toContainText("Cross done");
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(150);
    await page.keyboard.press("Space");
  }
  await expect(splits).toContainText("PLL 0.");

  // Off: one press stops.
  await page.getByLabel(/^Time each stage/).uncheck();
  await timeScramble(page);
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(timer).not.toHaveAttribute("data-phase", "running");
  await expect(splits).toHaveText("");
  const wait = synced(page);
  await page.getByTestId("last-solve").getByRole("button", { name: "+2" }).click();
  await wait;
  const saved = await (await page.request.get(`${PRIVATE}/api/state`)).json();
  type Saved = { ms: number; splits?: number[]; penalty?: string };
  const done = (Object.values(saved.state.solves) as Saved[]).filter((s) => s.splits?.length === 4);
  expect(done).toHaveLength(2);
  for (const s of done) expect(s.splits!.reduce((a, b) => a + b)).toBe(s.ms); // stages add up exactly

  await page.getByRole("link", { name: "Times", exact: true }).click();
  const stats = page.getByTestId("stage-stats");
  await expect(stats).toContainText("Stages, from 2 solves");
  for (const name of ["Cross", "F2L", "OLL", "PLL"])
    await expect(stats.getByRole("row").filter({ hasText: name })).toContainText(/\d%/);
  await page.getByLabel("Sort by").selectOption("F2L");
  await expect(page.getByRole("table", { name: "Solves" }).locator("tbody tr")).toHaveCount(4);
});

test("import preview and backup round trip", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/import`);
  await page
    .getByLabel("Algs to import")
    .fill("PLL,13,U R U R' U' R' F R2 U' R' U' R U R' F',Tee\nPLL,99,R");
  await page.getByRole("button", { name: "Preview changes" }).click();
  await expect(page.getByTestId("preview")).toContainText("1 rows read, 1 would change, 1 skipped");
  await page.getByRole("button", { name: "Apply 1 changes" }).click();
  await expect(page.getByText("Applied 1 changes.")).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).first().click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const file = await (await download).path();
  page.on("dialog", (d) => void d.accept());
  await page.getByLabel("Import backup").setInputFiles({
    name: "b.json",
    mimeType: "application/json",
    buffer: (await import("node:fs")).readFileSync(file),
  });
  await expect(page.getByText("Restored 119 edited cases and 0 times.")).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByTestId("PLL-T")).toContainText("Tee");
});

test("trainer orientation turns the cube and leaves the alg alone", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  const alg = page.getByTestId("alg");
  const stage = page.getByTestId("stage");
  await inSettings(page, async (sheet) => {
    await sheet.getByRole("switch", { name: "Always show alg" }).click();
    await sheet.getByRole("radio", { name: /^Best angle/ }).click();
  });
  const aufs = async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      seen.add((await stage.getAttribute("data-auf"))!);
      await expect(alg).not.toHaveText(/^\(U/);
      await page.keyboard.press("Space");
    }
    return [...seen];
  };
  expect(await aufs()).toEqual([""]);
  await inSettings(page, async (sheet) => {
    await sheet.getByRole("radio", { name: "Random" }).click();
    for (const name of ["Not turned", "Counterclockwise", "Flipped (180)"])
      await sheet.getByRole("button", { name, exact: true }).click();
    await sheet.getByRole("button", { name: "Clockwise", exact: true }).click(); // one has to stay
    await expect(sheet.getByRole("button", { name: "Clockwise", exact: true })).toHaveAttribute("aria-pressed", "true");
  });
  expect(await aufs()).toEqual(["U"]);
});

test("every case draws, and 3D plays", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  for (const card of await page.locator("main li").all()) await card.scrollIntoViewIfNeeded();
  await expect(page.locator("twisty-player")).toHaveCount(119, { timeout: 20000 });
  await expect(page.getByText("Cannot draw")).toHaveCount(0);
  await page.goto(`${PRIVATE}/algs/PLL-Aa`);
  for (const b of ["Clockwise", "Counterclockwise", "Flip", "Play", "Reset view"])
    await page.getByRole("button", { name: b, exact: true }).click();
  await expect(page.locator("twisty-player")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("an alg in my own notation keeps the picture", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/algs/OLL-33`);
  const play = page.getByRole("button", { name: "Play" });
  await expect(play).toBeEnabled();
  await page.getByLabel("Add my alg").fill("Sexy Sledge");
  await page.getByRole("button", { name: "Save alg" }).click();
  const wait = synced(page);
  await page.getByRole("button", { name: "Save anyway" }).click();
  await wait;
  await expect(page.getByTestId("angle-alg")).toHaveText("Sexy Sledge");
  await expect(page.locator("main twisty-player")).toHaveCount(1);
  await expect(page.getByText("This alg is in your own notation")).toBeVisible();
  await expect(play).toBeDisabled();
  await page.goto(`${PRIVATE}/algs`);
  const card = page.getByTestId("OLL-33");
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByText("Sexy Sledge")).toBeVisible();
  await expect(card.locator("twisty-player")).toHaveCount(1);
  await expect(page.getByText("Cannot draw this alg")).toHaveCount(0);
});

test("opening a case and going back keeps the library's filters", async ({ page }) => {
  await login(page);
  const cards = page.locator("main li");
  await page.getByRole("tab", { name: "OLL" }).click();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const edge = { position: { x: 4, y: 100 } };
  await page.getByTestId("OLL-1").click(edge);
  await page.getByTestId("OLL-3").click(edge);
  const wait = synced(page);
  await page.getByRole("group", { name: "Selected cases" }).getByRole("button", { name: "Learning" }).click();
  await wait;
  const toggles = page.getByRole("toolbar", { name: "Status filter" });
  await toggles.getByRole("button", { name: "Learning" }).click();
  await expect(page).toHaveURL(/\/algs\?set=OLL&status=yellow$/);
  const ids = await cards.locator("[data-testid]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  expect(ids.length).toBeGreaterThanOrEqual(2);
  expect(ids.every((id) => id?.startsWith("OLL-"))).toBe(true);

  await page.getByRole("link", { name: /^Edit / }).first().click();
  await expect(page).toHaveURL(new RegExp(`/algs/${ids[0]}[?]set=OLL&status=yellow$`));
  await page.getByRole("link", { name: "Next" }).click(); // the next case shown, not the next number
  await expect(page).toHaveURL(new RegExp(`/algs/${ids[1]}[?]`));
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(page.getByRole("tab", { name: "OLL" })).toHaveAttribute("aria-selected", "true");
  await expect(toggles.getByRole("button", { name: "Learning" })).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(ids.length);

  // The browser's back button and the menu's Library link come back to it too.
  await page.getByRole("link", { name: /^Edit / }).first().click();
  await expect(page.getByRole("link", { name: "Back to library" })).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveCount(ids.length);
  await page.getByRole("link", { name: /^Edit / }).first().click();
  await expect(page.getByRole("link", { name: "Back to library" })).toBeVisible();
  await page.locator("header").getByRole("link", { name: "Library", exact: true }).click();
  await expect(page).toHaveURL(/\/algs\?set=OLL&status=yellow$/);
  await expect(cards).toHaveCount(ids.length);
});

test("pressing space in the trainer saves how long each case took", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  const stage = page.getByTestId("stage");
  const clock = page.getByTestId("next-clock");
  await expect(clock).toContainText("Space or click: stop and next case");
  await expect(clock.locator("p").first()).not.toHaveText("0.00"); // runs without holding anything
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    seen.push((await stage.getAttribute("data-case"))!);
    await page.waitForTimeout(300);
    await page.keyboard.press("Space");
    await expect(stage).not.toHaveAttribute("data-case", seen[i]);
  }
  await expect(page.getByTestId("last-next")).toHaveText(/^Last 0\.[3-9]\d$/);

  // Time in the settings is not time on the case.
  await inSettings(page, async (sheet) => {
    await expect(sheet.getByRole("combobox", { name: "Session" })).toBeVisible();
    await expect(sheet.getByTestId("last-solve")).toBeVisible();
    await expect(sheet.locator("dl")).toContainText("Solves3");
  });
  await expect(clock).toContainText("Not timed");
  const wait = synced(page);
  await page.keyboard.press("Space");
  await wait;

  await page.goto(`${PRIVATE}/times`);
  const kind = page.getByRole("combobox", { name: "Kind of solve" });
  await expect(kind).toHaveValue("next");
  await expect(page.getByTestId("total-Solves")).toHaveText("3");
  await page.getByRole("button", { name: "By case" }).click();
  for (const id of new Set(seen))
    await expect(page.getByRole("table", { name: "Cases" })).toContainText(id.replace("-", " "));
  await page.goto(`${PRIVATE}/algs/${seen[0]}`);
  await expect(page.getByTestId("next-log")).toContainText("1 solves");
  await page.goto(`${PRIVATE}/algs/${["PLL-T", "PLL-Y", "PLL-Aa", "PLL-Ab"].find((id) => !seen.includes(id))}`);
  await expect(page.getByTestId("log")).toBeVisible();
  await expect(page.getByTestId("next-log")).toHaveCount(0);

  // Off, or automatic, nothing is saved.
  await page.goto(`${PRIVATE}/train`);
  await inSettings(page, (sheet) => sheet.getByRole("switch", { name: "Time each case" }).click());
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await page.goto(`${PRIVATE}/times`);
  await expect(page.getByTestId("total-Solves")).toHaveText("3");
});
