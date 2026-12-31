import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { resolve, join, relative } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
mkdirSync(".pilot", { recursive: true, mode: 0o700 });
const testDir = mkdtempSync(resolve(".pilot/http-test-")),
  dataPath = join(testDir, "data.json");
const port = 4188,
  base = "http://127.0.0.1:" + port;
let server;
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
const view = (token) => api("view", token);
let key = 0;
const send = (token, m, command) =>
  api("command", token, {
    roomId: m.roomId,
    revision: m.revision,
    key: "cmd-" + ++key,
    command,
  });
try {
  await start();
  const html = await fetch(base + "/multiplayer.html");
  assert.equal(html.status, 200);
  assert.match(await html.text(), /src\/multiplayer\/main.tsx/);
  const compiled = await fetch(base + "/src/multiplayer/main.tsx");
  assert.equal(compiled.status, 200);
  assert.match(await compiled.text(), /Create free pilot collection/);
  const [host, guest] = await Promise.all([
    api("register", undefined, { name: "Host HTTP" }, 201),
    api("register", undefined, { name: "Guest HTTP" }, 201),
  ]);
  const h = host.token,
    g = guest.token;
  assert.notEqual(h, g);
  let hv = await api("create", h, {}),
    gv = await api("join", g, { invite: hv.match.invite });
  hv = await view(h);
  let m = hv.match;
  const privateState = JSON.parse(readFileSync(dataPath, "utf8"));
  const game = privateState.rooms[m.roomId].game;
  for (const c of Object.values(game.cards).filter(
    (c) => c.owner === "ai" && (c.zone === "hand" || c.zone === "deck"),
  ))
    assert.ok(!JSON.stringify(hv).includes(c.id));
  assert.ok(!JSON.stringify(hv.match).includes('"seed"'));
  await api("view", undefined, undefined, 401);
  await api(
    "command",
    g,
    {
      roomId: m.roomId,
      revision: gv.match.revision,
      key: "wrong",
      command: { actor: "human", type: "PASS_PHASE" },
    },
    400,
  );
  for (const path of [
    "/" + relative(process.cwd(), dataPath),
    "/@fs/" + dataPath,
  ]) {
    const response = await fetch(base + path);
    const txt = await response.text();
    assert.ok(
      !txt.includes('"tokenHash"') && !txt.includes('"instances"'),
      "Private database leaked: " + path,
    );
    console.log("Protected data-file read:", response.status);
  }
  const spoofOrigin = await fetch(base + "/pilot-api/view", {
    headers: { Origin: "http://evil.invalid", Authorization: "Bearer " + h },
  });
  assert.equal(spoofOrigin.status, 403);
  await send(h, m, { type: "PASS_PHASE" });
  await stop();
  await start();
  hv = await view(h);
  gv = await view(g);
  assert.equal(hv.match.phase, "MAIN");
  assert.equal(gv.match.phase, "MAIN");
  let copy;
  for (let i = 0; i < 300 && !copy; i++) {
    hv = await view(h);
    m = hv.match;
    assert.equal(m.status, "ACTIVE");
    const chosen = m.priority === "human" ? h : g,
      v = chosen === h ? m : (await view(g)).match;
    if (v.pending) {
      await send(chosen, v, {
        type: "SELECT_TARGET",
        targetId: v.pending.targets[0],
      });
      continue;
    }
    if (chosen === h && (v.phase === "MAIN" || v.phase === "MAIN2")) {
      const c = v.cards.find(
        (c) =>
          c.owner === v.seat &&
          c.zone === "hand" &&
          c.cardType === "ARTIFACT" &&
          c.cost <= v.players[v.seat].energy &&
          !v.plays[c.id]?.requiresTarget,
      );
      if (c) {
        await send(h, v, { type: "PLAY_CARD", cardId: c.id });
        copy = c;
        break;
      }
    }
    if (v.phase === "END" && v.players[v.seat].handCount > 7) {
      const c =
        v.cards.find(
          (c) =>
            c.owner === v.seat &&
            c.zone === "hand" &&
            c.cardType !== "ARTIFACT",
        ) ?? v.cards.find((c) => c.owner === v.seat && c.zone === "hand");
      await send(chosen, v, { type: "DISCARD", cardId: c.id });
    } else await send(chosen, v, { type: "PASS_PHASE" });
  }
  assert.ok(copy, "No artifact deployed");
  await send(h, (await view(h)).match, { type: "CONCEDE" });
  const final = (await view(g)).match;
  assert.ok(final.loot.some((x) => x.id === copy.id));
  const settlement = {
    roomId: final.roomId,
    revision: final.revision,
    loot: copy.id,
  };
  await api("settle", g, settlement);
  await api("settle", g, settlement);
  await stop();
  await start();
  gv = await view(g);
  const captured = gv.collection.find((c) => c.instanceId === copy.id);
  assert.equal(captured.originalOwnerId, host.view.player.id);
  assert.equal(captured.currentOwnerId, guest.view.player.id);
  assert.equal(
    captured.history.filter((e) => e.type === "TRANSFERRED").length,
    1,
  );
  const newRoom = await api("create", g, { preferred: copy.id });
  await api("join", h, { invite: newRoom.match.invite });
  const rematchRaw = JSON.parse(readFileSync(dataPath, "utf8")).rooms[
    newRoom.match.roomId
  ].game;
  assert.equal(rematchRaw.cards[copy.id].owner, "human");
  // Drive actual legal play until captured copy is deployed again.
  let played = false;
  for (let i = 0; i < 300 && !played; i++) {
    const m = (await view(g)).match;
    assert.equal(m.status, "ACTIVE");
    const chosen = m.priority === "human" ? g : h,
      v = chosen === g ? m : (await view(h)).match;
    if (v.pending) {
      await send(chosen, v, {
        type: "SELECT_TARGET",
        targetId: v.pending.targets[0],
      });
      continue;
    }
    const c = v.cards.find((c) => c.id === copy.id && c.zone === "hand");
    if (
      chosen === g &&
      c &&
      v.plays[copy.id] &&
      c.cost <= v.players[v.seat].energy
    ) {
      await send(g, v, { type: "PLAY_CARD", cardId: copy.id });
      played = true;
      break;
    }
    if (v.phase === "END" && v.players[v.seat].handCount > 7) {
      const c = v.cards.find(
        (c) => c.owner === v.seat && c.zone === "hand" && c.id !== copy.id,
      );
      await send(chosen, v, { type: "DISCARD", cardId: c.id });
    } else await send(chosen, v, { type: "PASS_PHASE" });
  }
  assert.ok(played);
  const seen = (await view(h)).match.cards.find((c) => c.id === copy.id);
  assert.equal(seen.zone, "battlefield");
  assert.equal(seen.serial, copy.serial);
  assert.equal(seen.provenance.currentOwnerId, guest.view.player.id);
  console.log(
    "Two authenticated HTTP clients: independent identities, private hands, real capture once, two server restarts, reversed seats and same captured copy actually redeployed.",
  );
} finally {
  await stop();
  rmSync(testDir, { recursive: true, force: true });
}
