import { expect, test } from "@playwright/test";

const PRIVATE = "http://localhost:3301";
const PUBLIC = "http://localhost:3302";
const bearer = { authorization: `Bearer ${process.env.E2E_TOKEN}` };
const T = "2026-01-01T00:00:00.000Z";

test.beforeEach(async ({ request }) => {
  await request.post("http://localhost:3399/reset");
  await request.post("http://localhost:3397/reset");
});

const result = {
  solveId: "s1",
  scramble: "R U",
  moves: [
    { move: "U'", tStart: 100, tEnd: 200, confidence: 0.9 },
    { move: "R'", tStart: 300, tEnd: 420, confidence: 0.9 },
  ],
  overallConfidence: 0.9,
  flags: [],
};

test("processor reads a session and sends results with its token only", async ({ request, playwright }) => {
  const owner = await playwright.request.newContext();
  await owner.post(`${PRIVATE}/api/login`, { data: { passcode: process.env.E2E_PASSCODE } });
  const cookie = (await owner.post(`${PRIVATE}/api/login`, { data: { passcode: process.env.E2E_PASSCODE } }))
    .headers()["set-cookie"].split(";")[0];
  const put = await owner.put(`${PRIVATE}/api/state`, {
    headers: { cookie },
    data: {
      version: 1,
      cases: { "PLL-T": { myAlg: "R U R' U' R' F R2 U' R' U' R U R' F'", updatedAt: T } },
      recordings: { rec1: { startedAt: 1767225600000, view: "UF", beeps: true, updatedAt: T } },
      solves: {
        s2: { caseId: "", mode: "333", sessionId: "default", ms: 9000, at: T, recordingId: "rec1", startedAt: 1767225630000.5, scramble: "F" },
        s1: { caseId: "", mode: "333", sessionId: "default", ms: 8000, at: T, recordingId: "rec1", startedAt: 1767225610000.5, scramble: "R U" },
        s3: { caseId: "", mode: "333", sessionId: "default", ms: 8000, at: T },
      },
    },
  });
  expect(put.status()).toBe(200);

  const url = `${PRIVATE}/api/processor?session=rec1`;
  expect((await request.get(url)).status()).toBe(401);
  expect((await request.get(url, { headers: { authorization: "Bearer nope" } })).status()).toBe(401);
  expect((await request.get(`${PUBLIC}/api/processor?session=rec1`)).status()).toBe(401);
  const res = await request.get(url, { headers: bearer });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.session).toMatchObject({ id: "rec1", view: "UF", beeps: true });
  expect(body.solves.map((s: { solveId: string }) => s.solveId)).toEqual(["s1", "s2"]);
  expect(body.solves[0]).toMatchObject({ scramble: "R U", startedAt: 1767225610000.5, stoppedAt: 1767225618000.5 });
  expect(body.algs).toHaveLength(119);
  expect((await request.get(`${PRIVATE}/api/processor?session=__proto__`, { headers: bearer })).status()).toBe(404);

  const api = `${PRIVATE}/api/solves`;
  expect((await request.post(api, { data: { solves: [result] } })).status()).toBe(401);
  expect((await request.get(api, { headers: bearer })).status()).toBe(401);
  expect((await request.delete(`${api}?solve=s1&source=camera`, { headers: bearer })).status()).toBe(401);
  const bad = await request.post(api, { headers: bearer, data: { solves: [result, { ...result, scramble: "Q" }] } });
  expect(bad.status()).toBe(400);
  expect((await request.post(api, { headers: bearer, data: "null" })).status()).toBe(400);
  expect((await (await owner.get(api, { headers: { cookie } })).json()).solves).toEqual([]);
  const sent = await request.post(api, { headers: bearer, data: { solves: [result] } });
  expect(sent.status()).toBe(200);
  expect((await sent.json()).saved[0].summary.solved).toBe(true);
  const listed = (await (await owner.get(api, { headers: { cookie } })).json()).solves;
  expect(listed).toHaveLength(1);
  const full = (await (await owner.get(`${api}?solve=s1`, { headers: { cookie } })).json()).reconstructions;
  expect(full).toEqual([{ ...result, source: "camera" }]);
  await owner.dispose();
});

test("without Postgres the rest still works", async ({ request }) => {
  expect((await request.get(`${PUBLIC}/api/solves`)).status()).toBe(503);
  expect((await request.get(`${PUBLIC}/api/state`)).status()).toBe(200);
});
