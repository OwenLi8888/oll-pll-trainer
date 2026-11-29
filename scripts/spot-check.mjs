// Renders OLL 21, OLL 57, T and Ga next to their JPerm algs into docs/spot-check.png.
// Run against a server started with PUBLIC_READ=true:  node scripts/spot-check.mjs [url]
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:3000";
const ids = ["OLL-21", "OLL-57", "PLL-T", "PLL-Ga"];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
const url = (png) => `data:image/png;base64,${png.toString("base64")}`;
let html = '<body style="margin:8px;display:grid;grid-template-columns:1fr 1fr;gap:8px;width:1500px">';

for (const id of ids) {
  await page.goto(`${base}/algs/${id}`);
  await page.locator("twisty-player").waitFor();
  await page.waitForTimeout(2000);
  const detail = await page.screenshot();
  await page.goto(`${base}/algs`);
  const card = page.getByTestId(id);
  await card.scrollIntoViewIfNeeded();
  await card.locator("twisty-player").waitFor();
  await page.waitForTimeout(1500);
  const thumb = await card.screenshot();
  html += `<div style="display:flex;border:1px solid #ccc"><img width="530" src="${url(detail)}"><img width="205" style="align-self:start" src="${url(thumb)}"></div>`;
}
const sheet = await browser.newPage({ viewport: { width: 1520, height: 900 } });
await sheet.setContent(html);
mkdirSync("docs", { recursive: true });
await sheet.screenshot({ path: "docs/spot-check.png", fullPage: true });
await browser.close();
