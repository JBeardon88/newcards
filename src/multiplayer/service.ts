/** Local pilot: durable player IDs and collectible IDs live outside the two-seat V1 rules engine. */
import { definitions, cards } from "../data/cards";
import { RULES } from "../data/config";
import { deckErrors, autoBuild, mintCard } from "../economy/collection";
import { settle, settlementPreview } from "../economy/settlement";
import {
  actor,
  availableAttackers,
  availableBlockers,
  cost,
  createMatch,
  effectTargets,
  execute,
  playTargets,
  requiresPlayTarget,
  stats,
} from "../engine/rules";
import {
  other,
  type CardInstance,
  type HistoryEvent,
  type GameCommand,
  type GameState,
  type Owner,
  type Profile,
  type MatchCard,
} from "../engine/model";

type PlayerId = string;
type DurableHistory = Omit<
  HistoryEvent,
  "owner" | "previousOwner" | "newOwner" | "opponent"
> & {
  owner?: PlayerId;
  previousOwner?: PlayerId;
  newOwner?: PlayerId;
  opponent?: PlayerId;
};
export type DurableCard = Omit<
  CardInstance,
  "originalOwnerId" | "currentOwnerId" | "history"
> & {
  originalOwnerId: PlayerId;
  currentOwnerId: PlayerId;
  history: DurableHistory[];
};
type Player = { id: PlayerId; name: string; tokenHash: string };
type Room = {
  id: string;
  invite: string;
  host: PlayerId;
  guest?: PlayerId;
  preferred?: string;
  revision: number;
  game?: GameState;
  settled?: { loot?: string; at: string };
  requests: Record<string, string>;
};
export type PilotData = {
  version: 1;
  serial: number;
  players: Record<PlayerId, Player>;
  instances: Record<string, DurableCard>;
  rooms: Record<string, Room>;
};
export const emptyPilot = (): PilotData => ({
  version: 1,
  serial: 0,
  players: {},
  instances: {},
  rooms: {},
});
const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
type Payload = GameCommand extends infer C
  ? C extends { actor: Owner }
    ? Omit<C, "actor">
    : never
  : never;
const plainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function sanitize(raw: unknown): Payload {
  assert(plainObject(raw), "Expected a command object.");
  const id = (key: string) => {
    const v = raw[key];
    assert(validId(v), "Invalid " + key);
    return v;
  };
  switch (raw.type) {
    case "PLAY_CARD":
      return {
        type: raw.type,
        cardId: id("cardId"),
        ...(raw.targetId === undefined ? {} : { targetId: id("targetId") }),
      };
    case "EQUIP_ARTIFACT":
      return { type: raw.type, cardId: id("cardId"), targetId: id("targetId") };
    case "SELECT_TARGET":
      return { type: raw.type, targetId: id("targetId") };
    case "DISCARD":
      return { type: raw.type, cardId: id("cardId") };
    case "DECLARE_ATTACKERS": {
      assert(
        Array.isArray(raw.cardIds) &&
          raw.cardIds.length <= 100 &&
          raw.cardIds.every(validId),
        "Invalid attackers.",
      );
      return { type: raw.type, cardIds: raw.cardIds };
    }
    case "DECLARE_BLOCKERS": {
      assert(plainObject(raw.assignments), "Invalid blockers.");
      const entries = Object.entries(raw.assignments);
      assert(
        entries.length <= 100 &&
          entries.every(([a, b]) => validId(a) && validId(b)),
        "Invalid blocker assignment.",
      );
      return {
        type: raw.type,
        assignments: Object.fromEntries(entries) as Record<string, string>,
      };
    }
    case "PASS_PHASE":
    case "END_TURN":
    case "CONCEDE":
      return { type: raw.type };
    default:
      throw Error("Unknown command.");
  }
}
function blankProfile(serial = 0): Profile {
  return {
    version: 1,
    wallets: {
      human: { id: "human", name: "Host" },
      ai: { id: "ai", name: "Guest" },
    },
    instances: {},
    packs: [],
    decks: [],
    serial,
    packSerial: 0,
    rngState: 1,
    matches: [],
  };
}
function playerSeat(r: Room, id: PlayerId): Owner {
  if (r.host === id) return "human";
  if (r.guest === id) return "ai";
  throw Error("You are not a participant.");
}
const bySeat = (r: Room, s: Owner): PlayerId =>
  s === "human" ? r.host : r.guest!;
function remapEvent(r: Room, e: HistoryEvent): DurableHistory {
  return {
    ...e,
    owner: e.owner ? bySeat(r, e.owner) : undefined,
    opponent: e.opponent ? bySeat(r, e.opponent) : undefined,
    previousOwner: e.previousOwner ? bySeat(r, e.previousOwner) : undefined,
    newOwner: e.newOwner ? bySeat(r, e.newOwner) : undefined,
    ...(e.type === "ARTIFACT_CAPTURED" || e.type === "TRANSFERRED"
      ? { details: "Captured by winning player at settlement." }
      : {}),
  };
}
function projectProfile(data: PilotData, r: Room): Profile {
  const p = blankProfile(data.serial);
  for (const c of Object.values(data.instances)) {
    if (c.currentOwnerId !== r.host && c.currentOwnerId !== r.guest) continue;
    const seat = playerSeat(r, c.currentOwnerId);
    // Historical ownership never gets rewritten. The seat adapter holds no old provenance.
    p.instances[c.instanceId] = {
      ...c,
      originalOwnerId: seat,
      currentOwnerId: seat,
      history: [],
    };
  }
  return p;
}
function deckFor(p: Profile, seat: Owner, preferred?: string): string[] {
  if (preferred !== undefined) {
    assert(
      p.instances[preferred]?.currentOwnerId === seat &&
        p.instances[preferred]?.lifecycleStatus === "ALIVE",
      "Choose a living card you own.",
    );
  }
  let ids = autoBuild(p, seat, undefined, 0x12345678);
  if (preferred && !ids.includes(preferred)) {
    const def = p.instances[preferred].definitionId;
    const same = ids.filter((x) => p.instances[x].definitionId === def);
    const replace = same.length >= RULES.maxCopies ? same[0] : ids.at(-1)!;
    ids = ids.map((x) => (x === replace ? preferred : x));
  }
  const errors = deckErrors(p, ids, seat);
  assert(!errors.length, errors.join(" "));
  return ids;
}
const activeRoom = (d: PilotData, id: PlayerId) =>
  Object.values(d.rooms).find(
    (r) => !r.settled && (r.host === id || r.guest === id),
  );
function authorizeRoom(d: PilotData, id: PlayerId, roomId: string): Room {
  const r = d.rooms[roomId];
  assert(r, "Unknown room.");
  playerSeat(r, id);
  return r;
}
function displayName(d: PilotData, id: PlayerId) {
  return d.players[id]?.name ?? id;
}
export type PublicCard = Omit<DurableCard, "history"> & {
  ownerName: string;
  originalOwnerName: string;
  history: Array<
    DurableHistory & {
      ownerName?: string;
      opponentName?: string;
      previousOwnerName?: string;
      newOwnerName?: string;
    }
  >;
};
function publicCard(d: PilotData, c: DurableCard): PublicCard {
  return {
    ...structuredClone(c),
    ownerName: displayName(d, c.currentOwnerId),
    originalOwnerName: displayName(d, c.originalOwnerId),
    history: c.history.map((e) => ({
      ...structuredClone(e),
      ...(e.owner ? { ownerName: displayName(d, e.owner) } : {}),
      ...(e.opponent ? { opponentName: displayName(d, e.opponent) } : {}),
      ...(e.previousOwner
        ? { previousOwnerName: displayName(d, e.previousOwner) }
        : {}),
      ...(e.newOwner ? { newOwnerName: displayName(d, e.newOwner) } : {}),
    })),
  };
}
export interface MatchView {
  roomId: string;
  revision: number;
  seat: Owner;
  status: "WAITING" | "ACTIVE" | "FINISHED" | "SETTLED";
  invite?: string;
  names: Record<Owner, string>;
  players?: Record<
    Owner,
    { life: number; energy: number; handCount: number; deckCount: number }
  >;
  turn?: number;
  phase?: GameState["phase"];
  priority?: Owner;
  active?: Owner;
  winner?: Owner;
  result?: string;
  cards: Array<
    MatchCard & {
      serial?: number;
      name: string;
      attack: number;
      health: number;
      cost: number;
      rulesText: string;
      cardType: string;
      provenance?: PublicCard;
    }
  >;
  attackers: string[];
  legalAttackers: string[];
  legalBlockers: string[];
  pending?: { sourceId: string; targets: string[] };
  plays: Record<string, { targets: string[]; requiresTarget: boolean }>;
  log: string[];
  loot: Array<{ id: string; name: string; serial: number }>;
  captured?: PublicCard;
}
export type PilotView = {
  player: { id: PlayerId; name: string };
  collection: PublicCard[];
  match?: MatchView;
  recent: Array<{
    roomId: string;
    matchId: string;
    settledAt: string;
    opponent: string;
    winner: string;
    captured?: PublicCard;
  }>;
};
function viewMatch(d: PilotData, r: Room, id: PlayerId): MatchView {
  const seat = playerSeat(r, id),
    g = r.game;
  const names = {
    human: displayName(d, r.host),
    ai: r.guest ? displayName(d, r.guest) : "Waiting",
  };
  const view: MatchView = {
    roomId: r.id,
    revision: r.revision,
    seat,
    status: r.settled ? "SETTLED" : (g?.status ?? "WAITING"),
    ...(r.host === id && !r.guest ? { invite: r.invite } : {}),
    names,
    cards: [],
    attackers: [],
    legalAttackers: [],
    legalBlockers: [],
    plays: {},
    log: [],
    loot: [],
  };
  if (!g) return view;
  view.players = Object.fromEntries(
    (["human", "ai"] as const).map((o) => [
      o,
      {
        life: g.players[o].life,
        energy: g.players[o].energy,
        deckCount: g.players[o].deck.length,
        handCount: Object.values(g.cards).filter(
          (c) => c.owner === o && c.zone === "hand",
        ).length,
      },
    ]),
  ) as MatchView["players"];
  Object.assign(view, {
    turn: g.turn,
    phase: g.phase,
    active: g.active,
    priority: g.status === "ACTIVE" ? actor(g) : undefined,
    winner: g.winner,
    result: g.result,
    attackers: [...g.attackers],
  });
  // Never reveal deck order, seed, raw PRNG state, opponent hand or raw command/event history.
  const visible = Object.values(g.cards).filter(
    (c) =>
      c.zone === "battlefield" ||
      c.zone === "graveyard" ||
      (c.owner === seat && c.zone === "hand"),
  );
  view.cards = visible.map((c) => {
    const dfn = cards[c.definitionId],
      instance = d.instances[c.id];
    return {
      ...structuredClone(c),
      serial: instance?.serialNumber,
      name: dfn.name,
      ...stats(g, c),
      cost: cost(g, c),
      rulesText: dfn.rulesText,
      cardType: dfn.cardType,
      ...(instance ? { provenance: publicCard(d, instance) } : {}),
    };
  });
  const label = (s: string) =>
    s.replace(/\bhuman\b|\bai\b/g, (x) => names[x as Owner]);
  if (view.result) view.result = label(view.result);
  view.log = g.events
    .filter((e) => e.type !== "MATCH_ENTERED" && e.type !== "DRAWN")
    .slice(-24)
    .map((e) => label(e.details ?? e.type));
  if (actor(g) === seat && g.status === "ACTIVE") {
    if (g.pending.length)
      view.pending = {
        sourceId: g.pending[0].sourceId,
        targets: effectTargets(g, g.pending[0]),
      };
    else {
      if (g.phase === "ATTACK") view.legalAttackers = availableAttackers(g);
      if (g.phase === "BLOCK") view.legalBlockers = availableBlockers(g);
      if (g.phase === "MAIN" || g.phase === "MAIN2")
        for (const c of visible.filter(
          (c) => c.owner === seat && c.zone === "hand",
        ))
          view.plays[c.id] = {
            targets: playTargets(g, c),
            requiresTarget: requiresPlayTarget(c),
          };
    }
  }
  if (g.status === "FINISHED" && g.winner === seat && !r.settled)
    view.loot = settlementPreview(g).eligible.map((id) => ({
      id,
      name: cards[d.instances[id].definitionId].name,
      serial: d.instances[id].serialNumber,
    }));
  if (r.settled?.loot)
    view.captured = publicCard(d, d.instances[r.settled.loot]);
  return view;
}
export class PilotService {
  constructor(
    private data: PilotData,
    private save: (d: PilotData) => void,
    private seed: () => number = () =>
      crypto.getRandomValues(new Uint32Array(1))[0],
  ) {
    assert(data.version === 1, "Unsupported pilot state.");
  }
  private commit<T>(fn: (d: PilotData) => T): T {
    const draft = structuredClone(this.data),
      out = fn(draft);
    this.save(draft);
    this.data = draft;
    return out;
  }
  identity(hash: string): PlayerId | undefined {
    return Object.values(this.data.players).find((p) => p.tokenHash === hash)
      ?.id;
  }
  register(name: string, tokenHash: string): PlayerId {
    const cleaned = typeof name === "string" ? name.trim() : "";
    assert(
      cleaned.length >= 1 &&
        cleaned.length <= 30 &&
        !/[\u0000-\u001f]/.test(cleaned),
      "Choose a name of 1–30 characters.",
    );
    return this.commit((d) => {
      assert(
        Object.keys(d.players).length < 24,
        "Local pilot participant limit reached.",
      );
      const id = crypto.randomUUID();
      d.players[id] = { id, name: cleaned, tokenHash };
      // Free one-time pilot grant; sufficient duplicate inventory for several rematches.
      const p = blankProfile(d.serial);
      for (const def of definitions)
        for (let i = 0; i < 2; i++) {
          const c = mintCard(
            p,
            def.definitionId,
            "human",
            "free-pilot-starter",
          );
          d.instances[c.instanceId] = {
            ...c,
            originalOwnerId: id,
            currentOwnerId: id,
            history: c.history.map((e) => ({ ...e, owner: id })),
          };
        }
      d.serial = p.serial;
      return id;
    });
  }
  create(id: PlayerId, preferred?: string): void {
    this.commit((d) => {
      assert(!activeRoom(d, id), "Settle or cancel your current room first.");
      const room: Room = {
        id: crypto.randomUUID(),
        invite: crypto.randomUUID(),
        host: id,
        preferred,
        revision: 0,
        requests: {},
      };
      deckFor(projectProfile(d, room), "human", preferred);
      d.rooms[room.id] = room;
    });
  }
  join(id: PlayerId, invite: string, preferred?: string): void {
    this.commit((d) => {
      assert(!activeRoom(d, id), "Settle or cancel your current room first.");
      const room = Object.values(d.rooms).find(
        (r) => r.invite === invite && !r.guest && !r.settled,
      );
      assert(room && room.host !== id, "Invalid or used invitation.");
      room.guest = id;
      const p = projectProfile(d, room);
      room.game = createMatch(
        p,
        deckFor(p, "human", room.preferred),
        deckFor(p, "ai", preferred),
        this.seed(),
      );
      room.revision++;
    });
  }
  cancel(id: PlayerId, roomId: string) {
    this.commit((d) => {
      const r = authorizeRoom(d, id, roomId);
      assert(r.host === id && !r.guest, "Only a waiting host may cancel.");
      delete d.rooms[roomId];
    });
  }
  command(
    id: PlayerId,
    roomId: string,
    revision: number,
    key: string,
    raw: unknown,
  ): void {
    const payload = sanitize(raw);
    assert(validId(key), "Invalid request key.");
    this.commit((d) => {
      const r = authorizeRoom(d, id, roomId),
        seat = playerSeat(r, id);
      const requestKey = id + ":" + key,
        fingerprint = JSON.stringify(payload);
      if (Object.hasOwn(r.requests, requestKey)) {
        assert(
          r.requests[requestKey] === fingerprint,
          "Request key reused for different command.",
        );
        return;
      }
      assert(
        r.game && !r.settled && r.game.status === "ACTIVE",
        "No active game.",
      );
      assert(r.revision === revision, "Match changed; refresh and try again.");
      assert(
        Object.keys(r.requests).length < 20000,
        "Pilot match command limit reached.",
      );
      const result = execute(r.game, {
        ...payload,
        actor: seat,
      } as GameCommand);
      assert(!result.error, result.error ?? "Invalid command.");
      r.game = result.state;
      r.revision++;
      r.requests[requestKey] = fingerprint;
    });
  }
  settlement(
    id: PlayerId,
    roomId: string,
    revision: number,
    loot?: string,
  ): void {
    this.commit((d) => {
      const r = authorizeRoom(d, id, roomId),
        g = r.game;
      assert(
        g?.status === "FINISHED" && g.winner === playerSeat(r, id),
        "Only the winner can choose settlement.",
      );
      if (r.settled) {
        assert(r.settled.loot === loot, "Already settled with another choice.");
        return;
      }
      assert(r.revision === revision, "Match changed; refresh and try again.");
      const p = projectProfile(d, r);
      p.activeMatch = g;
      // Reuse V1 rules. Both seats are humans now, so neither seat receives automatic loot.
      const now = new Date().toISOString(),
        next = settle(p, loot, now, { autoLootForAi: false });
      for (const c of Object.values(g.cards)) {
        if (c.token) continue;
        const old = d.instances[c.id],
          updated = next.instances[c.id];
        assert(old && updated, "Missing collectible.");
        old.currentOwnerId = bySeat(r, updated.currentOwnerId);
        old.lifecycleStatus = updated.lifecycleStatus;
        old.history.push(...updated.history.map((e) => remapEvent(r, e)));
      }
      r.settled = { loot, at: now };
      r.revision++;
    });
  }
  view(id: PlayerId): PilotView {
    const d = this.data,
      p = d.players[id];
    assert(p, "Unknown participant.");
    const room = activeRoom(d, id);
    return {
      player: { id, name: p.name },
      collection: Object.values(d.instances)
        .filter((c) => c.currentOwnerId === id)
        .map((c) => publicCard(d, c)),
      ...(room ? { match: viewMatch(d, room, id) } : {}),
      recent: Object.values(d.rooms)
        .filter((r) => r.settled && (r.host === id || r.guest === id))
        .map((r) => ({
          roomId: r.id,
          matchId: r.game!.matchId,
          settledAt: r.settled!.at,
          opponent: displayName(d, bySeat(r, other(playerSeat(r, id)))),
          winner: displayName(d, bySeat(r, r.game!.winner!)),
          ...(r.settled?.loot
            ? { captured: publicCard(d, d.instances[r.settled.loot]) }
            : {}),
        }))
        .reverse(),
    };
  }
}
