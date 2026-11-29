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
const synced = (page: Page) =>
  page.waitForResponse(
    (r) => r.url().endsWith("/api/state") && r.request().method() === "PUT" && r.ok(),
  );

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:3399/reset");
});

test("private site shows only login", async ({ page, request }) => {
  for (const path of ["/", "/algs", "/algs/PLL-T", "/train", "/timer", "/times", "/import", "/settings", "/nope"]) {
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
  await page.getByLabel("OLL", { exact: true }).uncheck();
  await expect(page.getByTestId("progress")).toHaveText("1 / 21 in this round");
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
  await expect(algs.first()).toBeChecked(); // back to JPerm's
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
  for (const name of ["Library", "Train", "Timer", "Times", "Settings"])
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(page.locator("header").getByRole("link")).toHaveCount(5);
  expect((await page.locator("header").boundingBox())!.height).toBe(49);
});

test("library filters, sticky row and bulk selection", async ({ page }) => {
  await login(page);
  const cards = page.locator("main li");
  await expect(cards).toHaveCount(78);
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
  await expect(cards).toHaveCount(78);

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
  await page.getByRole("button", { name: "Reset to JPerm" }).click();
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

test("trainer filters, shortcuts, timer and saved settings", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await page.getByLabel("OLL", { exact: true }).uncheck();
  const progress = page.getByTestId("progress");
  const stage = page.getByTestId("stage");
  const seen = new Set<string>();
  for (let i = 1; i <= 21; i++) {
    await expect(progress).toHaveText(`${i} / 21 in this round`);
    seen.add((await stage.getAttribute("data-case"))!);
    await page.keyboard.press("Space");
  }
  expect(seen.size).toBe(21);
  await expect(progress).toHaveText("1 / 21 in this round");

  await expect(page.getByTestId("alg")).toHaveCount(0);
  await page.keyboard.press("a");
  await expect(page.getByTestId("alg")).toBeVisible();
  await page.keyboard.press("3");
  const learned = page.getByRole("button", { name: "Learned", exact: true });
  await expect(learned).toHaveAttribute("aria-pressed", "true");

  const slider = page.getByLabel("Seconds per case");
  const auto = page.getByLabel("Show a new case automatically");
  await expect(auto).not.toBeChecked();
  await slider.fill("1");
  await expect(auto).toBeChecked(); // moving the slider turns it on
  await page.waitForTimeout(1500);
  await expect(progress).toHaveText("1 / 21 in this round"); // waits for the sprint
  await page.getByRole("button", { name: "Start sprint" }).click();
  await expect(progress).toHaveText("3 / 21 in this round", { timeout: 6000 });
  await page.keyboard.press("Escape");
  await page.getByLabel("Cases per 60 seconds").fill("20");
  await expect(page.getByText("Speed: 3 s per case")).toBeVisible();
  await page.keyboard.press("s");
  await page.keyboard.press("p");
  const frozen = await progress.textContent();
  await page.waitForTimeout(3500);
  expect(await progress.textContent()).toBe(frozen);
  await page.keyboard.press("s");
  const wait = synced(page);
  await slider.fill("2.5");
  await expect(page.getByText("Speed: 2.5 s per case")).toBeVisible();
  await wait;

  await page.reload();
  await expect(page.getByText("Speed: 2.5 s per case")).toBeVisible();
  for (const s of ["Don't know", "Learning"]) await page.getByLabel(s, { exact: true }).uncheck();
  await expect(progress).toHaveText("1 / 1 in this round");
  await page.getByLabel("Learned", { exact: true }).uncheck();
  await expect(page.getByText("No cases match")).toBeVisible();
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
  await page.getByLabel("Solve timer").check();
  const progress = page.getByTestId("progress");
  await expect(progress).toHaveText("1 / 78 in this round");

  // A quick tap does not start. Esc records a DNF, with the running clock hidden.
  await page.keyboard.press("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "ready");
  await expect(page.getByTestId("last-solve")).toHaveCount(0);
  await page.keyboard.up("Space");
  await expect(page.getByTestId("timer")).toContainText(/\d\.\d\d/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("last-solve")).toContainText(/Last: DNF\(\d/);
  await page.getByLabel("Show time while solving").uncheck();
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");
  await page.keyboard.down("Space");
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  await expect(page.getByTestId("timer")).toContainText("Solving");
  await expect(page.getByTestId("timer")).not.toContainText(/\d\.\d\d/);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("timer")).toContainText(/\d\.\d\d/);
  page.on("dialog", (d) => void d.accept(d.type() === "prompt" ? "Evening" : undefined));
  await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");
  for (let i = 0; i < 2; i++)
    await page.getByTestId("last-solve").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("last-solve")).toHaveCount(0);
  await expect(progress).toHaveText("3 / 78 in this round");

  await solveOnce(page, 900);
  await expect(progress).toHaveText("4 / 78 in this round");
  await solveOnce(page, 100);
  for (let i = 0; i < 3; i++) await solveOnce(page, 400);
  await page.getByTestId("last-solve").getByRole("button", { name: "+2" }).click();
  await expect(page.getByTestId("last-solve")).toContainText(/Last: 2\.\d\d\+/);

  // A new session starts empty; this solve uses the mouse.
  await page.getByRole("button", { name: "New session" }).click();
  await expect(page.getByLabel("Session", { exact: true })).toHaveValue(/.+/);
  await expect(page.getByTestId("last-solve")).toHaveCount(0);
  const timer = page.getByTestId("timer");
  await timer.hover();
  await page.mouse.down();
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.mouse.up();
  await expect(timer).toHaveAttribute("data-phase", "running");
  const wait = synced(page);
  await page.getByTestId("timer-stop").click();
  await expect(page.getByTestId("last-solve")).toBeVisible();
  await wait;
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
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

test("trainer fits a laptop window, and a sprint hides everything else", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await expect(page.getByTestId("stage")).toBeVisible();
  const left = page.getByTestId("left-panel");
  const right = page.getByTestId("right-panel");
  const nav = page.locator("header");
  const fits = async (what: string) => {
    for (const [width, height] of [[1280, 580], [1366, 620], [1440, 709], [1536, 730], [1920, 950]]) {
      await page.setViewportSize({ width, height });
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const root = document.documentElement;
        if (root.scrollHeight > root.clientHeight) out.push(`page ${root.scrollHeight}`);
        if (root.scrollWidth > root.clientWidth) out.push(`wide ${root.scrollWidth}`);
        // Nothing may be cut off either.
        for (const el of document.querySelectorAll("main button, main input, main label, main dl, main p")) {
          const r = el.getBoundingClientRect();
          if (r.width && (r.bottom > root.clientHeight + 1 || r.right > root.clientWidth + 1))
            out.push(`${el.tagName} ${el.textContent?.slice(0, 30)} ${Math.round(r.bottom)}`);
        }
        const cube = document.querySelector("[data-testid=stage]")!.getBoundingClientRect();
        if (cube.height < 150) out.push(`cube ${Math.round(cube.height)}`);
        return out;
      });
      expect(problems, `${what} at ${width}x${height}`).toEqual([]);
    }
  };
  await page.getByLabel("Always show alg").check();
  await fits("flashing");
  const slider = (await page.getByLabel("Cases per 60 seconds").boundingBox())!;
  expect(slider.height).toBeGreaterThan(slider.width * 2); // upright
  await page.getByLabel("Solve timer").check();
  await fits("timer");

  // A running solve blanks the rest without moving anything.
  const timer = page.getByTestId("timer");
  const before = await timer.boundingBox();
  for (const part of [left, right, nav]) await expect(part).toBeVisible();
  await page.keyboard.down("Space");
  await expect(timer).toHaveAttribute("data-phase", "ready");
  await page.keyboard.up("Space");
  for (const part of [left, right, nav]) await expect(part).toBeHidden();
  expect(await timer.boundingBox()).toEqual(before);
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  for (const part of [left, right, nav]) await expect(part).toBeVisible();
  await expect(page.getByTestId("last-solve")).toBeVisible();
  await fits("timer with a time");

  // A sprint keeps them hidden between solves too.
  await page.getByRole("button", { name: "Start sprint" }).click();
  for (const part of [left, right, nav]) await expect(part).toBeHidden();
  await fits("sprint");
  for (let i = 0; i < 2; i++) {
    await expect(timer).toHaveAttribute("data-phase", "idle");
    await page.keyboard.down("Space");
    await expect(timer).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await page.waitForTimeout(100);
    await page.keyboard.press("Enter");
    for (const part of [left, right, nav]) await expect(part).toBeHidden();
  }
  await expect(timer).toHaveAttribute("data-phase", "idle");
  await page.keyboard.press("Escape");
  for (const part of [left, right, nav]) await expect(part).toBeVisible();

  // Leaving mid sprint brings the navigation back.
  await page.keyboard.press("s");
  await expect(nav).toBeHidden();
  await page.goBack();
  await expect(nav).toBeVisible();
});

test("smart practice picks without repeats and says why", async ({ page }) => {
  await login(page);
  await page.getByTestId("PLL-T").click({ position: { x: 4, y: 4 } });
  await page.goto(`${PRIVATE}/train`);
  await page.getByLabel("Smart practice").check();
  const progress = page.getByTestId("progress");
  const stage = page.getByTestId("stage");
  await expect(progress).toContainText("Case 1, picked because:");
  let last = "";
  for (let i = 2; i < 25; i++) {
    const id = (await stage.getAttribute("data-case"))!;
    expect(id).not.toBe(last);
    last = id;
    await page.keyboard.press("Space");
    await expect(progress).toContainText(`Case ${i},`);
  }
  for (const s of ["Don't know", "Learned"]) await page.getByLabel(s, { exact: true }).uncheck();
  await expect(progress).toHaveText("Case 1, picked because: not timed yet");
  await expect(stage).toHaveAttribute("data-case", "PLL-T");
  await page.getByLabel("Smart practice").uncheck();
  await expect(progress).toHaveText("1 / 1 in this round");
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
  await expect(page.getByTestId("only")).toContainText("Practising 1 picked cases");
  await expect(page.getByTestId("stage")).toHaveAttribute("data-case", "PLL-E");
  await page.getByRole("button", { name: "Use filters again" }).click();
  await expect(page.getByTestId("progress")).toHaveText("1 / 78 in this round");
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
    // The hint sits under the digits, so the pair is centered rather than the digits alone.
    expect(Math.abs(digits.y + digits.height / 2 - height / 2)).toBeLessThan(40);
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

  await page.getByRole("link", { name: "Settings" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const file = await (await download).path();
  page.on("dialog", (d) => void d.accept());
  await page.locator('input[type="file"]').setInputFiles({
    name: "b.json",
    mimeType: "application/json",
    buffer: (await import("node:fs")).readFileSync(file),
  });
  await expect(page.getByText("Restored 1 edited cases and 0 times.")).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByTestId("PLL-T")).toContainText("Tee");
});

test("trainer orientation turns the cube and leaves the alg alone", async ({ page }) => {
  await login(page);
  await page.goto(`${PRIVATE}/train`);
  await page.getByLabel("Always show alg").check();
  const alg = page.getByTestId("alg");
  const stage = page.getByTestId("stage");
  const aufs = async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      seen.add((await stage.getAttribute("data-auf"))!);
      await expect(alg).not.toHaveText(/^\(U/);
      await page.keyboard.press("Space");
    }
    return [...seen];
  };
  await page.getByLabel(/^Best angle/).check();
  expect(await aufs()).toEqual([""]);
  await page.getByLabel("Random", { exact: true }).check();
  for (const name of ["Not turned", "Counterclockwise", "Flipped (180)"])
    await page.getByLabel(name, { exact: true }).uncheck();
  expect(await aufs()).toEqual(["U"]);
  await page.getByLabel("Clockwise", { exact: true }).click();
  await expect(page.getByLabel("Clockwise", { exact: true })).toBeChecked(); // one has to stay
});

test("every case draws, and 3D plays", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  for (const card of await page.locator("main li").all()) await card.scrollIntoViewIfNeeded();
  await expect(page.locator("twisty-player")).toHaveCount(78, { timeout: 20000 });
  await expect(page.getByText("Cannot draw")).toHaveCount(0);
  await page.goto(`${PRIVATE}/algs/PLL-Aa`);
  for (const b of ["Clockwise", "Counterclockwise", "Flip", "Play", "Reset view"])
    await page.getByRole("button", { name: b, exact: true }).click();
  await expect(page.locator("twisty-player")).toHaveCount(1);
  expect(errors).toEqual([]);
});
