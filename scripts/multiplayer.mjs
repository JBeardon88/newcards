/** Local-only HTTP pilot. Never deploy this development server publicly. */
import { createServer as createVite } from "vite";
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { dirname, resolve } from "node:path";

const dataPath = resolve(process.env.NEWCARDS_PILOT_DATA || ".pilot/data.json");
const port = Number(process.env.NEWCARDS_PILOT_PORT || 4174);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("Invalid pilot port.");
const host = "127.0.0.1";
const vite = await createVite({
  configFile: false,
  server: {
    middlewareMode: true,
    watch: null,
    hmr: false,
    fs: {
      deny: [
        "**/.env*",
        "**/.git/**",
        "**/.pilot/**",
        dataPath,
        dataPath + ".tmp",
        "**/*.{crt,pem,key}",
      ],
    },
  },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "spa",
  logLevel: "error",
});
const { PilotService, emptyPilot } = await vite.ssrLoadModule(
  "/src/multiplayer/service.ts",
);
const persist = (state) => {
  mkdirSync(dirname(dataPath), { recursive: true, mode: 0o700 });
  const tmp = dataPath + ".tmp";
  writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  renameSync(tmp, dataPath);
};
const authority = new PilotService(
  existsSync(dataPath)
    ? JSON.parse(readFileSync(dataPath, "utf-8"))
    : emptyPilot(),
  persist,
);
const hash = (token) => createHash("sha256").update(token).digest("hex");
function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(JSON.stringify(data));
}
async function body(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw Error("JSON request required.");
  let size = 0,
    chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw Error("Request too large.");
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("JSON object required.");
  return data;
}
const route = async (req, res) => {
  const url = new URL(req.url, "http://" + host + ":" + port);
  const origin = req.headers.origin;
  // Local pilot only. Same-origin JSON+Authorization API and no cross-origin grants.
  if (
    !["127.0.0.1:" + port, "localhost:" + port].includes(req.headers.host) ||
    (origin && origin !== "http://" + req.headers.host)
  )
    return json(res, 403, { error: "Local same-origin requests only." });
  if (!url.pathname.startsWith("/pilot-api/"))
    return vite.middlewares(req, res);
  try {
    const path = url.pathname.slice("/pilot-api/".length);
    if (path === "register" && req.method === "POST") {
      const data = await body(req),
        token = randomBytes(32).toString("base64url");
      const id = authority.register(data.name, hash(token));
      return json(res, 201, { token, view: authority.view(id) });
    }
    const match = (req.headers.authorization || "").match(
      /^Bearer ([A-Za-z0-9_-]{43})$/,
    );
    const id = match && authority.identity(hash(match[1]));
    if (!id)
      return json(res, 401, { error: "Use a valid local pilot identity." });
    if (path === "view" && req.method === "GET")
      return json(res, 200, authority.view(id));
    if (req.method !== "POST")
      return json(res, 405, { error: "POST required." });
    const data = await body(req);
    switch (path) {
      case "create":
        authority.create(id, data.preferred || undefined);
        break;
      case "join":
        authority.join(id, data.invite, data.preferred || undefined);
        break;
      case "cancel":
        authority.cancel(id, data.roomId);
        break;
      case "command":
        authority.command(
          id,
          data.roomId,
          data.revision,
          data.key,
          data.command,
        );
        break;
      case "settle":
        authority.settlement(
          id,
          data.roomId,
          data.revision,
          data.loot || undefined,
        );
        break;
      default:
        return json(res, 404, { error: "Unknown route." });
    }
    return json(res, 200, authority.view(id));
  } catch (err) {
    return json(res, 400, {
      error: err instanceof Error ? err.message : "Invalid request.",
    });
  }
};
const server = createServer((req, res) => {
  route(req, res).catch(() => json(res, 500, { error: "Pilot server error." }));
});
server.listen(port, host, () =>
  console.log(
    "Local multiplayer pilot: http://" +
      host +
      ":" +
      port +
      "/multiplayer.html",
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    server.close(async () => {
      await vite.close();
      process.exit(0);
    });
  });
