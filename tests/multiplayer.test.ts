import { describe, expect, it } from "vitest";
import {
  PilotService,
  emptyPilot,
  type PilotData,
} from "../src/multiplayer/service";
import { cards } from "../src/data/cards";

function setup() {
  let snapshot = emptyPilot();
  const save = (d: PilotData) => {
    snapshot = structuredClone(d);
  };
  const service = new PilotService(snapshot, save, () => 17);
  const host = service.register("Test host", "hash-host"),
    guest = service.register("Test guest", "hash-guest");
  return { service, host, guest, snapshot: () => snapshot, save };
}
function command(s: PilotService, id: string, c: Record<string, unknown>) {
  const m = s.view(id).match!;
  s.command(id, m.roomId, m.revision, crypto.randomUUID(), c);
}
describe("local private rematch authority", () => {
  it("binds commands to durable players, projects private state and rejects stale/duplicate commands", () => {
    const { service: s, host, guest, snapshot, save } = setup();
    s.create(host);
    const waiting = s.view(host).match!;
    expect(waiting.status).toBe("WAITING");
    s.join(guest, waiting.invite!);
    const h = s.view(host),
      g = s.view(guest),
      raw = snapshot().rooms[waiting.roomId].game!;
    expect(g.match!.invite).toBeUndefined();
    expect(h.match!.seat).toBe("human");
    expect(g.match!.seat).toBe("ai");
    const hidden = Object.values(raw.cards).filter(
      (c) => c.owner === "ai" && (c.zone === "hand" || c.zone === "deck"),
    );
    for (const c of hidden) expect(JSON.stringify(h)).not.toContain(c.id);
    expect(h.match).not.toHaveProperty("seed");
    expect(h.match).not.toHaveProperty("rngState");
    expect(h.match!.players!.human).not.toHaveProperty("deck");
    expect(h.match!.players!.ai.handCount).toBe(6);
    expect(() =>
      s.command(guest, waiting.roomId, g.match!.revision, "attack", {
        actor: "human",
        type: "PASS_PHASE",
      }),
    ).toThrow("priority");
    expect(() =>
      s.command(host, waiting.roomId, h.match!.revision, "bad", {
        type: "PLAY_CARD",
        cardId: hidden[0].id,
      }),
    ).toThrow();
    s.command(host, waiting.roomId, h.match!.revision, "valid", {
      type: "PASS_PHASE",
    });
    const revision = s.view(host).match!.revision;
    s.command(host, waiting.roomId, h.match!.revision, "valid", {
      type: "PASS_PHASE",
    });
    expect(s.view(host).match!.revision).toBe(revision);
    expect(() =>
      s.command(host, waiting.roomId, h.match!.revision, "stale", {
        type: "PASS_PHASE",
      }),
    ).toThrow("changed");
    expect(() =>
      s.command(host, waiting.roomId, revision, "valid", { type: "CONCEDE" }),
    ).toThrow("reused");
    const resumed = new PilotService(snapshot(), save, () => 17);
    expect(resumed.identity("hash-host")).toBe(host);
    expect(resumed.view(host).match!.revision).toBe(revision);
    expect(resumed.view(guest).match!.phase).toBe("MAIN");
  });
  it("a captured copy survives restarting and seat reversal in a later real match", () => {
    const { service: s, host, guest, snapshot, save } = setup();
    const intended = s
      .view(host)
      .collection.find(
        (c) =>
          cards[c.definitionId].cardType === "ARTIFACT" &&
          cards[c.definitionId].cost <= 3,
      )!;
    s.create(host, intended.instanceId);
    s.join(guest, s.view(host).match!.invite!);
    let artifact: string | undefined;
    // Progress real, legal turns until a host artifact can be played. No fixture game mutations.
    for (let i = 0; i < 250 && !artifact; i++) {
      const m = s.view(host).match!;
      if (m.status !== "ACTIVE") break;
      const id = m.priority === "human" ? host : guest,
        v = s.view(id).match!;
      if (v.pending) {
        command(s, id, {
          type: "SELECT_TARGET",
          targetId: v.pending.targets[0],
        });
        continue;
      }
      if (id === host && (v.phase === "MAIN" || v.phase === "MAIN2")) {
        const c = v.cards.find(
          (c) =>
            c.owner === v.seat &&
            c.zone === "hand" &&
            c.cardType === "ARTIFACT" &&
            c.cost <= v.players![v.seat].energy &&
            !v.plays[c.id]?.requiresTarget,
        );
        if (c) {
          command(s, host, { type: "PLAY_CARD", cardId: c.id });
          artifact = c.id;
          break;
        }
      }
      if (v.phase === "END" && v.players![v.seat].handCount > 7) {
        const c =
          v.cards.find(
            (c) =>
              c.owner === v.seat &&
              c.zone === "hand" &&
              c.cardType !== "ARTIFACT",
          ) ?? v.cards.find((c) => c.owner === v.seat && c.zone === "hand")!;
        command(s, id, { type: "DISCARD", cardId: c.id });
      } else command(s, id, { type: "PASS_PHASE" });
    }
    expect(artifact).toBeTruthy();
    const copy = artifact!;
    const original = s
      .view(host)
      .collection.find((c) => c.instanceId === copy)!;
    expect(s.view(guest).match!.cards.some((c) => c.id === copy)).toBe(true);
    command(s, host, { type: "CONCEDE" });
    const final = s.view(guest).match!;
    expect(final.loot.some((l) => l.id === copy)).toBe(true);
    expect(() =>
      s.settlement(host, final.roomId, final.revision, copy),
    ).toThrow("winner");
    s.settlement(guest, final.roomId, final.revision, copy);
    s.settlement(guest, final.roomId, final.revision, copy);
    const captured = s
      .view(guest)
      .collection.find((c) => c.instanceId === copy)!;
    expect(captured.originalOwnerId).toBe(host);
    expect(captured.currentOwnerId).toBe(guest);
    expect(captured.serialNumber).toBe(original.serialNumber);
    expect(
      captured.history.filter((e) => e.type === "TRANSFERRED"),
    ).toHaveLength(1);
    expect(
      captured.history.find((e) => e.type === "TRANSFERRED"),
    ).toMatchObject({
      previousOwner: host,
      newOwner: guest,
      matchId:
        final.roomId === snapshot().rooms[final.roomId].id
          ? snapshot().rooms[final.roomId].game!.matchId
          : "invalid",
    });
    expect(s.view(host).collection.some((c) => c.instanceId === copy)).toBe(
      false,
    );
    const resumed = new PilotService(snapshot(), save, () => 17);
    resumed.create(guest, copy);
    resumed.join(host, resumed.view(guest).match!.invite!);
    const again = resumed.view(guest).match!;
    expect(again.seat).toBe("human");
    const rematchGame = snapshot().rooms[again.roomId].game!;
    expect(rematchGame.cards[copy]).toMatchObject({
      id: copy,
      owner: "human",
      definitionId: original.definitionId,
    });
    // Drive the rematch to the actual deployment of the captured card, with no state injection.
    let played = false;
    for (let i = 0; i < 300 && !played; i++) {
      const m = resumed.view(guest).match!;
      if (m.status !== "ACTIVE") break;
      const id = m.priority === "human" ? guest : host,
        v = resumed.view(id).match!;
      if (v.pending) {
        command(resumed, id, {
          type: "SELECT_TARGET",
          targetId: v.pending.targets[0],
        });
        continue;
      }
      const c = v.cards.find((c) => c.id === copy && c.zone === "hand");
      if (
        id === guest &&
        c &&
        v.plays[copy] &&
        c.cost <= v.players![v.seat].energy
      ) {
        command(resumed, guest, { type: "PLAY_CARD", cardId: copy });
        played = true;
        break;
      }
      if (v.phase === "END" && v.players![v.seat].handCount > 7) {
        const discard = v.cards.find(
          (c) => c.owner === v.seat && c.zone === "hand" && c.id !== copy,
        )!;
        command(resumed, id, { type: "DISCARD", cardId: discard.id });
      } else command(resumed, id, { type: "PASS_PHASE" });
    }
    expect(played).toBe(true);
    expect(
      resumed.view(host).match!.cards.find((c) => c.id === copy),
    ).toMatchObject({
      zone: "battlefield",
      serial: original.serialNumber,
      provenance: { originalOwnerId: host, currentOwnerId: guest },
    });
  });
});
