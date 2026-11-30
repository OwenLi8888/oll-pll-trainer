import { expect, test } from "@playwright/test";

const PRIVATE = "http://localhost:3301";
const bearer = { authorization: `Bearer ${process.env.E2E_TOKEN}` };

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:3399/reset");
  await request.post("http://localhost:3397/reset");
});

test("a recorded session flashes, times solves and reaches the processor", async ({ page, request }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${PRIVATE}/login`);
  await page.getByLabel("Passcode").fill(process.env.E2E_PASSCODE!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${PRIVATE}/algs`);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.goto(`${PRIVATE}/record`);
  await page.getByLabel(/Top and back/).check();
  const t0 = Date.now();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByTestId("sync-flash")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Show the solved cube" })).toBeVisible({ timeout: 10000 });
  expect(Date.now() - t0).toBeGreaterThan(4500);
  await page.getByRole("button", { name: "Start solving" }).click();

  const scramble = page.getByTestId("scramble");
  const used: string[] = [];
  const started: number[] = [];
  for (let i = 0; i < 3; i++) {
    await expect(scramble).toHaveAttribute("data-ready", "true", { timeout: 15000 });
    await expect(page.getByTestId("solve-number")).toHaveText(`Solve ${i + 1}`);
    used.push((await scramble.textContent())!);
    await page.keyboard.down("Space");
    await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    started.push(Date.now());
    await expect(scramble).toBeHidden(); // nothing but the clock during a solve
    await page.waitForTimeout(300);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("timer")).toHaveAttribute("data-phase", "idle");
  }
  expect(new Set(used).size).toBe(3);
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByTestId("sync-flash")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recorded 3 solves" })).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  const command = (await page.getByTestId("command").first().textContent())!;
  const id = /--session (\w+)/.exec(command)![1];
  const res = await request.get(`${PRIVATE}/api/processor?session=${id}`, { headers: bearer });
  const body = await res.json();
  expect(body.session).toMatchObject({ id, view: "UB", beeps: true });
  expect(body.session.endedAt).toBeGreaterThan(body.session.startedAt);
  expect(body.solves.map((s: { scramble: string }) => s.scramble)).toEqual(used);
  for (const [i, s] of body.solves.entries()) {
    expect(Math.abs(s.startedAt - started[i])).toBeLessThan(150);
    expect(s.stoppedAt - s.startedAt).toBeGreaterThanOrEqual(300);
  }
  expect(errors).toEqual([]);
});

test("an unfinished session can be continued", async ({ page }) => {
  await page.goto(`${PRIVATE}/login`);
  await page.getByLabel("Passcode").fill(process.env.E2E_PASSCODE!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${PRIVATE}/algs`);
  await page.goto(`${PRIVATE}/record`);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Show the solved cube" })).toBeVisible({ timeout: 10000 });
  await page.reload();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("solve-number")).toHaveText("Solve 1");
  await page.getByRole("button", { name: "End without the code" }).click();
  await expect(page.getByRole("heading", { name: "Recorded 0 solves" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
});
