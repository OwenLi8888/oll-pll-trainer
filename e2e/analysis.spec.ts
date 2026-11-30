import { Alg } from "cubing/alg";
import { expect, test, type Page } from "@playwright/test";

const PRIVATE = "http://localhost:3301";
const bearer = { authorization: `Bearer ${process.env.E2E_TOKEN}` };
const T = "2026-01-01T00:00:00.000Z";

// White cross on the bottom: cross, four pairs, OLL 27, T perm, AUF.
const STEPS = ["z2 D R F", "R U R'", "L' U' L", "R' U R", "L U L'", "R U R' U R U2 R'", "R U R' U' R' F R2 U' R' U' R U R' F'", "U'"];
const SOLUTION = STEPS.join(" ").split(" ");
const SCRAMBLE = `z2 ${new Alg(SOLUTION.join(" ")).invert()}`;
/** The same cube without rotations, as a scramble has to be. Turning the cube over by z2 renames faces. */
const faces: Record<string, string> = { U: "D", D: "U", R: "L", L: "R", F: "F", B: "B" };
const PLAIN = SCRAMBLE.split(" ")
  .filter((m) => !m.startsWith("z"))
  .map((m) => faces[m[0]] + m.slice(1).replace("2'", "2"))
  .join(" ");

const timed = (slow = 1) => {
  let t = 300;
  return SOLUTION.map((move) => {
    const m = { move, tStart: t, tEnd: t + 120, confidence: 0.95 };
    t += (move === "F'" ? 900 : 180) * slow;
    return m;
  });
};

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:3399/reset");
  await request.post("http://localhost:3397/reset");
});

async function login(page: Page) {
  await page.goto(`${PRIVATE}/login`);
  await page.getByLabel("Passcode").fill(process.env.E2E_PASSCODE!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${PRIVATE}/algs`);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}

/** Solves of one filmed session, without their moves. */
async function addSolves(page: Page, n: number) {
  const solves = Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      `s${i}`,
      {
        caseId: "", mode: "333", sessionId: "default", ms: 9500 + i * 100, scramble: PLAIN,
        at: `2026-01-01T00:0${i}:00.000Z`, recordingId: "rec1", startedAt: 1767225600000 + i * 60000,
      },
    ]),
  );
  const res = await page.request.put(`${PRIVATE}/api/state`, {
    data: {
      version: 1, cases: {}, solves,
      recordings: { rec1: { startedAt: 1767225600000, view: "UF", beeps: true, updatedAt: T } },
    },
    headers: { cookie: (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ") },
  });
  expect(res.status()).toBe(200);
}
const result = (solveId: string, patch = {}) => ({
  solveId, scramble: PLAIN, moves: timed(), overallConfidence: 0.95, flags: [], ...patch,
});

test("session view lists splits, leaves doubtful solves out and averages cases", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await addSolves(page, 4);
  const sent = await request.post(`${PRIVATE}/api/solves`, {
    headers: bearer,
    data: {
      solves: [
        result("s0"),
        result("s1", { moves: timed(1.1) }),
        result("s2", { overallConfidence: 0.4, flags: ["low-confidence"] }),
      ],
    },
  });
  expect((await sent.json()).saved.map((s: { summary: { solved: boolean } }) => s.summary.solved)).toEqual([true, true, true]);

  await page.reload();
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await page.getByLabel("Session").selectOption("rec1");
  await expect(page).toHaveURL(/session=rec1/);
  const table = page.getByRole("table", { name: "Solves" });
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(table.getByText("Needs review")).toHaveCount(1);
  await expect(table.getByText("No moves")).toHaveCount(1); // s3 was filmed but never reconstructed
  await expect(table.getByRole("link", { name: "PLL T" })).toHaveCount(3);
  for (const name of ["Total", "Cross", "F2L", "OLL", "PLL"])
    await expect(page.getByTestId(`average-${name}`).locator("td").nth(1)).toHaveText("2");
  await page.getByLabel("Count solves that need review").check();
  await expect(page.getByTestId("average-PLL").locator("td").nth(1)).toHaveText("3");
  await page.getByRole("button", { name: "Cases" }).click();
  const cases = page.getByRole("table", { name: "Cases" });
  await expect(cases.locator("tbody tr")).toHaveCount(2);
  await expect(cases.locator("tbody tr", { hasText: "PLL T" }).locator("td").nth(1)).toHaveText("3");
  expect(errors).toEqual([]);
});

test("one solve: steps, graph, replay and case links", async ({ page, request }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await addSolves(page, 1);
  await request.post(`${PRIVATE}/api/solves`, { headers: bearer, data: { solves: [result("s0", { flags: ["alg-deviation"] })] } });
  await page.goto(`${PRIVATE}/analysis/s0`);
  for (const name of ["Cross", "Pair 1", "Pair 4", "OLL", "PLL", "AUF"])
    await expect(page.getByTestId(`step-${name}`)).toBeVisible();
  await expect(page.getByTestId("step-total")).toContainText("Solved");
  await expect(page.getByTestId("confidence")).toContainText("Alg deviation");
  await expect(page.getByTestId("cases").getByRole("link", { name: "OLL 27" })).toHaveAttribute("href", "/algs/OLL-27");
  await expect(page.getByTestId("cases").getByRole("link", { name: "PLL T" })).toHaveAttribute("href", "/algs/PLL-T");

  const chart = page.getByTestId("tps");
  const bars = await chart.locator("[data-bin]").count();
  expect(bars).toBeGreaterThan(5);
  await expect(chart.locator("[data-step]")).toHaveCount(8);
  expect(await chart.locator("[data-pause]").count()).toBeGreaterThan(0);
  await chart.getByRole("button", { name: /noisy/ }).click();
  expect(await chart.locator("[data-bin]").count()).toBeGreaterThan(bars);
  await chart.getByRole("button", { name: /rolling/ }).click();
  await expect(chart.locator("[data-line]")).toHaveCount(1);
  await chart.getByRole("button", { name: "0.5 s bins" }).click();

  // The graph, the replay and the list of moves share one moment.
  await expect(page.getByTestId("replay")).toHaveAttribute("data-ready", "true", { timeout: 15000 });
  const cubeAt = () =>
    page.getByTestId("replay").locator("twisty-player").evaluate(async (p) => {
      const model = (p as unknown as { experimentalModel: { detailedTimelineInfo: { get(): Promise<{ timestamp: number }> } } }).experimentalModel;
      return (await model.detailedTimelineInfo.get()).timestamp;
    });
  const slider = chart.getByRole("slider");
  const box = (await slider.boundingBox())!;
  await slider.click({ position: { x: box.width / 2, y: 80 } });
  const middle = Number(await slider.getAttribute("aria-valuenow"));
  expect(middle).toBeGreaterThan(1000);
  await expect.poll(cubeAt).toBeGreaterThan(1000);
  const moves = page.getByRole("region", { name: "Moves" });
  await expect(moves.locator('[aria-current="true"]')).toHaveCount(1);
  await moves.getByRole("button").last().click();
  await expect(page.getByTestId("tps-now")).toContainText("AUF");
  await moves.getByRole("button").first().click();
  await page.getByRole("button", { name: "Play" }).click();
  await expect.poll(async () => Number(await slider.getAttribute("aria-valuenow"))).toBeGreaterThan(900);
  await page.getByRole("button", { name: "Pause" }).click();
  const stopped = await slider.getAttribute("aria-valuenow");
  await page.waitForTimeout(200);
  expect(await slider.getAttribute("aria-valuenow")).toBe(stopped);
  await slider.click({ position: { x: box.width * 0.6, y: 80 } });
  await page.screenshot({ path: info.outputPath("solve.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("phone.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("moves can be typed in, edited and deleted", async ({ page }) => {
  await login(page);
  await addSolves(page, 1);
  await page.goto(`${PRIVATE}/analysis/s0`);
  await page.getByRole("button", { name: "Type in the moves" }).click();
  const field = page.getByLabel("Moves of this solve");
  await field.fill("R Q");
  await page.getByRole("button", { name: "Save moves" }).click();
  await expect(page.getByText('"Q" is not a move.')).toBeVisible();
  await field.fill(STEPS.join(" // step\n"));
  await page.getByRole("button", { name: "Save moves" }).click();
  await expect(page.getByTestId("step-total")).toContainText("Solved");
  await expect(page.getByTestId("confidence")).toContainText("Times estimated");
  await page.getByRole("button", { name: "Edit the moves" }).click();
  await expect(field).toHaveValue(SOLUTION.join(" "));
  await field.fill(SOLUTION.slice(0, -1).join(" "));
  await page.getByRole("button", { name: "Save moves" }).click();
  await expect(page.getByTestId("step-total")).toContainText("Not solved");
  await expect(page.getByTestId("confidence")).toContainText("Needs review");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete these moves" }).click();
  await expect(page.getByText("No moves for this solve yet.")).toBeVisible();
});

test("without Postgres the analysis page says so", async ({ page }) => {
  await page.goto("http://localhost:3302/analysis");
  await expect(page.getByText("Postgres is not configured")).toBeVisible();
});
