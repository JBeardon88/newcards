import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import type { MatchView, PilotView, PublicCard } from "./service";
import type { Owner } from "../engine/model";
import "../ui/styles.css";
import "./pilot.css";
const KEY = "newcards.multiplayer.session";
async function request<T>(
  path: string,
  token?: string,
  data?: unknown,
): Promise<T> {
  const res = await fetch("/pilot-api/" + path, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error ?? "Pilot unavailable.");
  return result;
}
type CardView = MatchView["cards"][number];
function Pilot() {
  const [token, setToken] = useState(localStorage.getItem(KEY) ?? "");
  const [view, setView] = useState<PilotView>();
  const [name, setName] = useState(""),
    [recovery, setRecovery] = useState(""),
    [invite, setInvite] = useState(""),
    [preferred, setPreferred] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [detail, setDetail] = useState<PublicCard>();
  const pending = useRef(false);
  const epoch = useRef(0);
  const mutate = async (fn: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    epoch.current++;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!token) return;
    let alive = true;
    let polling = false;
    async function poll() {
      if (!alive || pending.current || polling) return;
      polling = true;
      const generation = epoch.current;
      try {
        const candidate = await request<PilotView>("view", token);
        if (alive && generation === epoch.current && !pending.current)
          setView(candidate);
      } catch (e) {
        if (alive && generation === epoch.current && !pending.current)
          setError(String(e));
      } finally {
        polling = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 1100);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [token]);
  const identify = (key: string, v: PilotView) => {
    localStorage.setItem(KEY, key);
    setToken(key);
    setView(v);
  };
  const action = (path: string, data: unknown) =>
    mutate(async () => {
      setView(await request<PilotView>(path, token, data));
    });
  const match = view?.match;
  return (
    <main className="pilot-shell">
      <header>
        <p className="eyebrow">Newcards · Private rematch lab</p>
        <h1>What becomes of the sword?</h1>
        <p>
          Local two-player pilot. Free starter cards; permanent loss and capture
          within this pilot. The operator controls this database. Nothing here
          proves decentralization.
        </p>
        <a href="/">Return to single-player</a>
      </header>
      {error && (
        <p className="pilot-error" role="alert">
          {error}
        </p>
      )}
      {!view ? (
        <section className="pilot-panel">
          <h2>Enter the lab</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void mutate(async () => {
                const r = await request<{ token: string; view: PilotView }>(
                  "register",
                  undefined,
                  { name },
                );
                identify(r.token, r.view);
              });
            }}
          >
            <label>
              Handle{" "}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                required
              />
            </label>
            <button disabled={busy}>Create free pilot collection</button>
          </form>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void mutate(async () => {
                const k = recovery.trim();
                identify(k, await request<PilotView>("view", k));
              });
            }}
          >
            <label>
              Existing private key{" "}
              <input
                type="password"
                value={recovery}
                onChange={(e) => setRecovery(e.target.value)}
                required
              />
            </label>
            <button disabled={busy}>Resume identity</button>
          </form>
          {token && (
            <button
              className="secondary"
              onClick={() => {
                localStorage.removeItem(KEY);
                setToken("");
                setError("");
              }}
            >
              Forget this saved key
            </button>
          )}
        </section>
      ) : (
        <>
          <section className="pilot-panel">
            <h2>
              {view.player.name} ·{" "}
              {
                view.collection.filter((c) => c.lifecycleStatus === "ALIVE")
                  .length
              }{" "}
              usable cards
            </h2>
            <details>
              <summary>Keep a private recovery key</summary>
              <p>
                This key grants control of your pilot collection. Keep it
                private.
              </p>
              <code className="pilot-key">{token}</code>
            </details>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                localStorage.removeItem(KEY);
                setView(undefined);
                setToken("");
                setRecovery("");
              }}
            >
              Sign out of this browser
            </button>
          </section>
          {!match ? (
            <section className="pilot-panel">
              <h2>A direct challenge</h2>
              <p>
                Both players receive legal auto-built decks. Choose a particular
                collectible to guarantee it enters your next deck.
              </p>
              <label>
                Preferred copy{" "}
                <select
                  value={preferred}
                  onChange={(e) => setPreferred(e.target.value)}
                >
                  <option value="">Auto-build</option>
                  {view.collection
                    .filter((c) => c.lifecycleStatus === "ALIVE")
                    .map((c) => (
                      <option key={c.instanceId} value={c.instanceId}>
                        {c.definitionId} #{c.serialNumber}
                        {c.history.some((e) => e.type === "ARTIFACT_CAPTURED")
                          ? " · captured"
                          : ""}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() => void action("create", { preferred })}
              >
                Create challenge
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void action("join", { invite: invite.trim(), preferred });
                }}
              >
                <label>
                  Challenge code{" "}
                  <input
                    value={invite}
                    onChange={(e) => setInvite(e.target.value)}
                    required
                  />
                </label>
                <button disabled={busy}>Join challenge</button>
              </form>
            </section>
          ) : match.status === "WAITING" ? (
            <section className="pilot-panel">
              <h2>Waiting for a friend</h2>
              <p>
                Share this one-time challenge code with the second local player.
              </p>
              <code className="pilot-key">{match.invite}</code>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void action("cancel", { roomId: match.roomId })}
              >
                Cancel waiting room
              </button>
            </section>
          ) : (
            <MatchBoard
              key={match.roomId}
              match={match}
              busy={busy}
              inspect={setDetail}
              action={action}
            />
          )}
          <section className="pilot-panel">
            <h2>Completed encounters</h2>
            {view.recent.length === 0 ? (
              <p>None yet.</p>
            ) : (
              view.recent.map((r) => (
                <article key={r.roomId}>
                  <p>
                    Against {r.opponent} · {r.winner} won ·{" "}
                    {r.settledAt.slice(0, 10)}
                    <br />
                    <small>Match {r.matchId}</small>
                  </p>
                  {r.captured && (
                    <button
                      className="secondary"
                      onClick={() => setDetail(r.captured)}
                    >
                      Captured: {r.captured.definitionId} #
                      {r.captured.serialNumber}
                    </button>
                  )}
                </article>
              ))
            )}
          </section>
          <details className="pilot-panel">
            <summary>Your collection and provenance</summary>
            <div className="pilot-collection">
              {[...view.collection]
                .sort(
                  (a, b) =>
                    Number(
                      b.history.some((e) => e.type === "ARTIFACT_CAPTURED"),
                    ) -
                    Number(
                      a.history.some((e) => e.type === "ARTIFACT_CAPTURED"),
                    ),
                )
                .map((c) => (
                  <button
                    className="secondary"
                    key={c.instanceId}
                    onClick={() => setDetail(c)}
                  >
                    {c.definitionId} #{c.serialNumber} · {c.lifecycleStatus}
                  </button>
                ))}
            </div>
          </details>
        </>
      )}
      {detail && (
        <section
          className="pilot-inspection"
          role="dialog"
          aria-modal="true"
          aria-label="Collectible provenance"
        >
          <div className="pilot-panel">
            <button onClick={() => setDetail(undefined)}>Close</button>
            <h2>
              {detail.definitionId} #{detail.serialNumber}
            </h2>
            <p>
              Persistent copy ID: <code>{detail.instanceId}</code>
            </p>
            <p>
              Origin: {detail.packId} · {detail.lifecycleStatus}
            </p>
            <p>
              Original owner: {detail.originalOwnerName} · Current owner:{" "}
              {detail.ownerName}
            </p>
            <ol>
              {detail.history.map((e, i) => (
                <li key={i}>
                  {e.timestamp.slice(0, 10)} · {e.type}{" "}
                  {e.matchId && <small> · match {e.matchId}</small>}
                  <br />
                  {e.details}{" "}
                  {e.previousOwner && (
                    <small>
                      {" "}
                      · {e.previousOwnerName} to {e.newOwnerName}
                    </small>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}
    </main>
  );
}
function MatchBoard({
  match: m,
  busy,
  inspect,
  action,
}: {
  match: MatchView;
  busy: boolean;
  inspect: (c: PublicCard) => void;
  action: (path: string, data: unknown) => Promise<void>;
}) {
  const mine = m.priority === m.seat && m.status === "ACTIVE";
  const [targets, setTargets] = useState<Record<string, string>>({}),
    [attackers, setAttackers] = useState<string[]>([]),
    [blocks, setBlocks] = useState<Record<string, string>>({}),
    [loot, setLoot] = useState("");
  const opponent: Owner = m.seat === "human" ? "ai" : "human";
  const send = (command: unknown) =>
    void action("command", {
      roomId: m.roomId,
      revision: m.revision,
      key: crypto.randomUUID(),
      command,
    });
  const name = (id: string) =>
    m.cards.find((c) => c.id === id)?.name ?? m.names[id as Owner] ?? "Unknown";
  const mkCard = (c: CardView) => (
    <article className="pilot-card" key={c.id}>
      <h3>
        {c.name} <small>#{c.serial ?? "token"}</small>
      </h3>
      <p>
        {c.cardType} · {c.cost} energy
        {c.cardType === "CREATURE" ? " · " + c.attack + "/" + c.health : ""}
        {c.tapped ? " · Tapped" : ""}
        {c.sick && c.cardType === "CREATURE" ? " · Summoning sick" : ""}
      </p>
      <p>{c.rulesText}</p>
      {c.provenance && (
        <button className="secondary" onClick={() => inspect(c.provenance!)}>
          Inspect history
        </button>
      )}
      {mine && m.plays[c.id] && (
        <>
          {m.plays[c.id].targets.length > 0 && (
            <select
              aria-label={"Target for " + c.name}
              value={targets[c.id] ?? ""}
              onChange={(e) =>
                setTargets({ ...targets, [c.id]: e.target.value })
              }
            >
              <option value="">Choose target</option>
              {m.plays[c.id].targets.map((t) => (
                <option key={t} value={t}>
                  {name(t)}
                </option>
              ))}
            </select>
          )}
          <button
            disabled={
              busy ||
              m.players![m.seat].energy < c.cost ||
              (m.plays[c.id].requiresTarget && !targets[c.id])
            }
            onClick={() =>
              send({
                type: "PLAY_CARD",
                cardId: c.id,
                ...(targets[c.id] ? { targetId: targets[c.id] } : {}),
              })
            }
          >
            Play {c.name}
          </button>
        </>
      )}
      {mine &&
        m.phase === "END" &&
        c.zone === "hand" &&
        c.owner === m.seat &&
        m.players![m.seat].handCount > 7 && (
          <button
            disabled={busy}
            onClick={() => send({ type: "DISCARD", cardId: c.id })}
          >
            Discard
          </button>
        )}
      {mine &&
        c.owner === m.seat &&
        c.zone === "battlefield" &&
        c.cardType === "ARTIFACT" &&
        !m.pending &&
        (m.phase === "MAIN" || m.phase === "MAIN2") && (
          <>
            <select
              aria-label={"Bearer for " + c.name}
              value={targets[c.id] ?? ""}
              onChange={(e) =>
                setTargets({ ...targets, [c.id]: e.target.value })
              }
            >
              <option value="">Choose creature</option>
              {m.cards
                .filter(
                  (t) =>
                    t.owner === m.seat &&
                    t.zone === "battlefield" &&
                    t.cardType === "CREATURE" &&
                    t.id !== c.attachedTo,
                )
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
            <button
              disabled={busy || !targets[c.id] || m.players![m.seat].energy < 1}
              onClick={() =>
                send({
                  type: "EQUIP_ARTIFACT",
                  cardId: c.id,
                  targetId: targets[c.id],
                })
              }
            >
              Attach (1 energy)
            </button>
          </>
        )}
    </article>
  );
  return (
    <section className="pilot-panel">
      <h2>
        Turn {m.turn} · {m.phase} ·{" "}
        {m.status === "ACTIVE"
          ? mine
            ? "Your decision"
            : "Waiting for " + m.names[opponent]
          : m.names[m.winner!] + " won"}
      </h2>
      {([opponent, m.seat] as const).map((o) => (
        <section key={o} className="pilot-board">
          <h3>
            {m.names[o]} · ♥ {m.players![o].life} · ϟ {m.players![o].energy} ·
            Hand {m.players![o].handCount} · Deck {m.players![o].deckCount}
          </h3>
          <div className="pilot-cards">
            {m.cards
              .filter((c) => c.owner === o && c.zone === "battlefield")
              .map(mkCard)}
          </div>
          <details>
            <summary>Graveyard</summary>
            <div className="pilot-cards">
              {m.cards
                .filter((c) => c.owner === o && c.zone === "graveyard")
                .map(mkCard)}
            </div>
          </details>
        </section>
      ))}
      {m.status === "FINISHED" ? (
        <div>
          <p>
            {m.result}. Cards still in the graveyard will be lost permanently in
            this pilot.
          </p>
          {m.winner === m.seat ? (
            <>
              <label>
                Capture one surviving deployed artifact{" "}
                <select value={loot} onChange={(e) => setLoot(e.target.value)}>
                  <option value="">Decline capture</option>
                  {m.loot.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} #{c.serial}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  void action("settle", {
                    roomId: m.roomId,
                    revision: m.revision,
                    loot,
                  })
                }
              >
                Settle match
              </button>
            </>
          ) : (
            <p>Waiting for the winner to settle.</p>
          )}
        </div>
      ) : (
        <>
          {mine && m.pending ? (
            <div>
              <h3>Choose effect target</h3>
              {m.pending.targets.map((t) => (
                <button
                  key={t}
                  disabled={busy}
                  onClick={() => send({ type: "SELECT_TARGET", targetId: t })}
                >
                  {name(t)}
                </button>
              ))}
            </div>
          ) : (
            mine && (
              <>
                {m.phase === "ATTACK" && (
                  <div>
                    <h3>Choose attackers</h3>
                    {m.legalAttackers.map((id) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={attackers.includes(id)}
                          onChange={(e) =>
                            setAttackers(
                              e.target.checked
                                ? [...attackers, id]
                                : attackers.filter((x) => x !== id),
                            )
                          }
                        />
                        {name(id)}
                      </label>
                    ))}
                    <button
                      disabled={busy}
                      onClick={() => {
                        send({
                          type: "DECLARE_ATTACKERS",
                          cardIds: attackers.filter((x) =>
                            m.legalAttackers.includes(x),
                          ),
                        });
                        setAttackers([]);
                      }}
                    >
                      Declare attackers
                    </button>
                  </div>
                )}
                {m.phase === "BLOCK" && (
                  <div>
                    <h3>Choose blockers</h3>
                    {m.attackers.map((id) => (
                      <label key={id}>
                        {name(id)}{" "}
                        <select
                          value={blocks[id] ?? ""}
                          onChange={(e) =>
                            setBlocks({ ...blocks, [id]: e.target.value })
                          }
                        >
                          <option value="">Unblocked</option>
                          {m.legalBlockers
                            .filter(
                              (b) =>
                                !Object.entries(blocks).some(
                                  ([a, v]) => a !== id && v === b,
                                ),
                            )
                            .map((b) => (
                              <option value={b} key={b}>
                                {name(b)}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                    <button
                      disabled={busy}
                      onClick={() => {
                        send({
                          type: "DECLARE_BLOCKERS",
                          assignments: Object.fromEntries(
                            Object.entries(blocks).filter(
                              ([a, b]) =>
                                m.attackers.includes(a) &&
                                m.legalBlockers.includes(b),
                            ),
                          ),
                        });
                        setBlocks({});
                      }}
                    >
                      Resolve blockers
                    </button>
                  </div>
                )}
                {m.phase !== "BLOCK" && (
                  <button
                    disabled={
                      busy ||
                      (m.phase === "END" && m.players![m.seat].handCount > 7)
                    }
                    onClick={() => send({ type: "PASS_PHASE" })}
                  >
                    Continue phase
                  </button>
                )}
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Concede? Losses and artifact capture still apply.",
                      )
                    )
                      send({ type: "CONCEDE" });
                  }}
                >
                  Concede
                </button>
              </>
            )
          )}
          <h3>Your hand</h3>
          <div className="pilot-cards">
            {m.cards
              .filter((c) => c.owner === m.seat && c.zone === "hand")
              .map(mkCard)}
          </div>
        </>
      )}
      <details open>
        <summary>Recent public events</summary>
        <ol>
          {m.log.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ol>
      </details>
    </section>
  );
}
createRoot(document.getElementById("root")!).render(<Pilot />);
