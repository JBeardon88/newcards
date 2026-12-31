import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const testDir = mkdtempSync(join(tmpdir(), "newcards-mp-proof-")),
  dataPath = join(testDir, "data.json");
const port = 4187,
  base = "http://127.0.0.1:" + port;
let server, browser;
async function start() {
  server = spawn(process.execPath, ["scripts/multiplayer.mjs"], {
    env: {
      ...process.env,
      NEWCARDS_PILOT_PORT: String(port),
      NEWCARDS_PILOT_DATA: dataPath,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Pilot server startup timeout")),
      20000,
    );
    server.stdout.on("data", (chunk) => {
      if (String(chunk).includes("Local multiplayer pilot:")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.stderr.on("data", (chunk) => process.stderr.write(chunk));
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error("Pilot exited: " + code));
    });
  });
}
async function stop() {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
}
const api = async (path, token, data, status = 200) => {
  const response = await fetch(base + "/pilot-api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload).slice(0, 250));
  return payload;
};
try {
  await start();
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || "/usr/bin/chromium",
    args: ["--disable-gpu"],
  });
  const hostContext = await browser.newContext(),
    guestContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
  const [host, guest] = await Promise.all([
    hostContext.newPage(),
    guestContext.newPage(),
  ]);
  const errors = [];
  for (const page of [host, guest])
    page.on("pageerror", (err) => errors.push(String(err)));
  async function register(page, name) {
    await page.goto(base + "/multiplayer.html");
    await page.getByLabel("Handle").fill(name);
    await page
      .getByRole("button", { name: "Create free pilot collection" })
      .click();
    await page.getByRole("heading", { name: /A direct challenge/ }).waitFor();
    return page.evaluate(() =>
      localStorage.getItem("newcards.multiplayer.session"),
    );
  }
  const hostToken = await register(host, "Host Test"),
    guestToken = await register(guest, "Guest Test");
  assert.notEqual(hostToken, guestToken);
  await host
    .getByRole("button", { name: "Create challenge", exact: true })
    .click();
  await host.getByRole("heading", { name: "Waiting for a friend" }).waitFor();
  const invite = await host
    .locator(".pilot-panel")
    .filter({ hasText: "Waiting for a friend" })
    .locator("code")
    .innerText();
  await guest.getByLabel("Challenge code").fill(invite);
  await guest.getByRole("button", { name: "Join challenge" }).click();
  await host.getByRole("heading", { name: /Your decision/ }).waitFor();
  await guest.getByRole("heading", { name: /Waiting for Host Test/ }).waitFor();
  console.log(
    "Two independent browser identities created and joined one real challenge.",
  );
  assert.equal(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
    true,
    "Mobile overflow",
  );
  const raw = JSON.parse(readFileSync(dataPath, "utf8")),
    room = Object.values(raw.rooms)[0];
  const h = await api("view", hostToken),
    g = await api("view", guestToken);
  assert.ok(!JSON.stringify(h.match).includes('"seed"'));
  assert.ok(!JSON.stringify(g.match).includes('"rngState"'));
  for (const c of Object.values(room.game.cards).filter(
    (c) => c.owner === "ai" && c.zone === "hand",
  ))
    assert.ok(!JSON.stringify(h).includes(c.id));
  await api("view", undefined, undefined, 401);
  await api(
    "command",
    guestToken,
    {
      roomId: room.id,
      revision: g.match.revision,
      key: "wrong-actor",
      command: { actor: "human", type: "PASS_PHASE" },
    },
    400,
  );
  for (const path of ["/@fs/" + dataPath, "/.pilot/data.json"]) {
    const response = await fetch(base + path);
    const text = await response.text();
    assert.ok(
      !text.includes('"tokenHash"') && !text.includes('"instances"'),
      "Private data leaked",
    );
  }
  await host
    .getByRole("button", { name: "Continue phase", exact: true })
    .click();
  await guest
    .getByRole("heading", { name: /MAIN · Waiting for Host Test/ })
    .waitFor();
  await guest.reload();
  await guest
    .getByRole("heading", { name: /MAIN · Waiting for Host Test/ })
    .waitFor();
  await stop();
  await start();
  await host.reload();
  await guest.reload();
  await host.getByRole("heading", { name: /MAIN · Your decision/ }).waitFor();
  await guest
    .getByRole("heading", { name: /MAIN · Waiting for Host Test/ })
    .waitFor();
  console.log(
    "Both browser profiles resumed after reload and server process restart. Unauthenticated, spoofed and data-file requests rejected.",
  );
  host.once("dialog", (d) => d.accept());
  await host.getByRole("button", { name: "Concede", exact: true }).click();
  await guest
    .getByRole("button", { name: "Settle match", exact: true })
    .waitFor();
  await guest
    .getByRole("button", { name: "Settle match", exact: true })
    .click();
  await guest.getByRole("heading", { name: "A direct challenge" }).waitFor();
  await host.getByRole("heading", { name: "A direct challenge" }).waitFor();
  assert.equal((await api("view", guestToken)).recent.length, 1);
  assert.equal((await api("view", hostToken)).recent.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    "Actual browser match settled; both players returned to lobby; no page errors.",
  );
} finally {
  await browser?.close();
  await stop();
  rmSync(testDir, { recursive: true, force: true });
}
