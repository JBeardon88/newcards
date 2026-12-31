import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

// Test the actual production build at the same subpath as the Arcade.
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--base", "/newcards/",
    "--host", "127.0.0.1", "--port", "5189", "--strictPort"],
  { stdio: ["ignore", "pipe", "pipe"] },
);
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.on("data", (d) => {
      if (String(d).includes("Local:")) resolve();
    });
    server.stderr.on("data", (d) => process.stderr.write(d));
    server.once("exit", (c) => reject(new Error(`Vite exited ${c}`)));
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("newcards.profile")));
  await page.goto("http://127.0.0.1:5189/newcards/");
  await page.locator(".pack").first().waitFor();
  const baseline = await read();
  const baselineCount = baseline.packs.length;
  assert(baselineCount > 0);
  await page.evaluate(() => localStorage.setItem("other-arcade-game.save", "leave-alone"));
  await page.locator(".pack").first().click();
  const progressed = await read();
  assert(progressed.packs.some((p) => p.openedAt));
  assert(Object.values(progressed.instances).some((c) => c.currentOwnerId === "human"));
  await page.reload();
  await page.locator(".pack").first().waitFor();
  assert.deepEqual(await read(), progressed, "progress persisted across reload");

  // Cancelling a reset must not change either persisted or visible progress.
  page.once("dialog", async (dialog) => {
    assert(dialog.message().includes("permanently deletes"));
    await dialog.dismiss();
  });
  const reset = page.getByRole("button", { name: "Reset local game", exact: true });
  await reset.click();
  assert.deepEqual(await read(), progressed);

  // Phone users should also have an obvious reset control. Confirm a fresh start.
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await reset.isVisible());
  page.once("dialog", (dialog) => dialog.accept());
  await Promise.all([page.waitForEvent("load"), reset.click()]);
  await page.locator(".pack").first().waitFor();
  const fresh = await read();
  assert.equal(fresh.packs.length, baselineCount);
  assert(fresh.packs.every((p) => !p.openedAt));
  assert(Object.values(fresh.instances).every((c) => c.currentOwnerId === "ai"));
  assert.equal(fresh.decks.length, 0);
  assert.equal(fresh.matches.length, 0);
  assert(!fresh.activeMatch);
  const oldIds = new Set(Object.keys(progressed.instances));
  assert(Object.keys(fresh.instances).every((id) => !oldIds.has(id)));
  assert(fresh.packs.every((p) => !progressed.packs.some((q) => q.packId === p.packId)));
  assert.equal(await page.evaluate(() => localStorage.getItem("other-arcade-game.save")), "leave-alone");

  // Corrupt profile recovery shares the exact same safe reset path.
  await page.evaluate(() => localStorage.setItem("newcards.profile", "not valid JSON"));
  await page.reload();
  await page.getByRole("heading", { name: "Save could not be loaded" }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("newcards.profile")), "not valid JSON");
  page.once("dialog", (dialog) => dialog.accept());
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reset local profile" }).click()]);
  await page.locator(".pack").first().waitFor();
  assert.equal((await read()).packs.length, baselineCount);
  assert.equal(await page.evaluate(() => localStorage.getItem("other-arcade-game.save")), "leave-alone");
  assert.deepEqual(errors, []);
  console.log("Production reset verified: persisted progress, cancel, phone-visible control, complete fresh profile, corrupt-save recovery, unrelated storage preserved.");
} finally {
  await browser?.close();
  server.kill();
}
