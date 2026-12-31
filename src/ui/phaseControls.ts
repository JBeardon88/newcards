import type { GameCommand, GameState, Phase } from "../engine/model";
import { RULES } from "../data/config";
import { actor, availableAttackers, availableBlockers, cost, creatures, definition, effectTargets, playTargets, requiresPlayTarget, zone } from "../engine/rules";

export const phases: { id: Phase; label: string }[] = [
  { id: "UPKEEP", label: "Upkeep" },
  { id: "MAIN", label: "Main I" },
  { id: "ATTACK", label: "Attack" },
  { id: "BLOCK", label: "Block" },
  { id: "MAIN2", label: "Main II" },
  { id: "END", label: "End" },
];

export function legalHumanCards(s: GameState): Set<string> {
  const result = new Set<string>();
  if (s.status !== "ACTIVE" || actor(s) !== "human") return result;
  if (s.pending.length) return new Set(effectTargets(s, s.pending[0]));
  if (s.phase === "MAIN" || s.phase === "MAIN2") {
    for (const c of zone(s, "human", "hand")) {
      if (cost(s, c) <= s.players.human.energy && (!requiresPlayTarget(c) || playTargets(s, c).length))
        result.add(c.id);
    }
    if (s.players.human.energy >= RULES.equipCost)
      for (const c of zone(s, "human", "battlefield")) {
        if (definition(c).cardType === "ARTIFACT" && creatures(s, "human").some(t => t.id !== c.attachedTo))
          result.add(c.id);
      }
  } else if (s.phase === "ATTACK") {
    availableAttackers(s).forEach(id => result.add(id));
  } else if (s.phase === "BLOCK" && s.attackers.length) {
    availableBlockers(s).forEach(id => result.add(id));
  } else if (s.phase === "END" && zone(s, "human", "hand").length > RULES.maxHand) {
    zone(s, "human", "hand").forEach(c => result.add(c.id));
  }
  return result;
}

/** Never choose an optional action for the human. A no-block resolution is forced
 * only when no eligible blocker/attacker pair exists. Pending effects always stop. */
export function emptyPhaseCommand(s: GameState): GameCommand | undefined {
  if (s.status !== "ACTIVE" || actor(s) !== "human" || s.pending.length || legalHumanCards(s).size)
    return;
  return s.phase === "BLOCK"
    ? { actor: "human", type: "DECLARE_BLOCKERS", assignments: {} }
    : { actor: "human", type: "PASS_PHASE" };
}
