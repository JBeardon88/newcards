import type { DragEventHandler } from "react";
import { sets } from "../content/catalog";
import { cards } from "../data/cards";
import type { CardInstance, MatchCard, GameState } from "../engine/model";
import { stats } from "../engine/rules";
export function Card({
  instance,
  matchCard,
  game,
  onClick,
  selected = false,
  disabled = false,
  label,
  onDragStart,
  onDragEnd,
  dragging = false,
  dropTarget = false,
  legal = false,
}: {
  instance?: CardInstance;
  matchCard?: MatchCard;
  game?: GameState;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  label?: string;
  onDragStart?: DragEventHandler<HTMLButtonElement>;
  onDragEnd?: DragEventHandler<HTMLButtonElement>;
  dragging?: boolean;
  dropTarget?: boolean;
  legal?: boolean;
}) {
  const d = cards[(instance?.definitionId ?? matchCard?.definitionId)!];
  const power =
    game && matchCard
      ? stats(game, matchCard)
      : { attack: d.attack, health: d.health };
  return (
    <button
      title={`${legal ? "Legal action · " : ""}${d.name}${matchCard?.tapped ? " · Tapped" : ""}${matchCard?.attachedTo && game ? ` · Attached to ${cards[game.cards[matchCard.attachedTo].definitionId].name}` : ""} · ${d.cost} energy · ${d.rulesText}`}
      disabled={disabled}
      onClick={onClick}
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      data-legal-action={legal || undefined}
      data-card-id={matchCard?.id}
      data-instance-id={instance?.instanceId}
      data-drop-target={
        matchCard?.zone === "battlefield" ? matchCard.id : undefined
      }
      className={`card ${d.art} ${selected ? "selected" : ""} ${matchCard?.tapped ? "tapped" : ""} ${dragging ? "dragging" : ""} ${dropTarget ? "drop-target" : ""} ${legal ? "legal-action" : ""}`}
      aria-label={
        label ??
        `${d.name}${instance ? ` #${instance.serialNumber}` : ""}${matchCard?.tapped ? " · Tapped" : ""}${matchCard?.attachedTo && game ? ` · Attached to ${cards[game.cards[matchCard.attachedTo].definitionId].name}` : ""}`
      }
    >
      <div className="card-top">
        <strong>{d.name}</strong>
        <b className="cost">{d.cost}</b>
      </div>
      <div className="art">
        <span>
          {d.cardType === "CREATURE"
            ? sets[d.setId].art.symbol
            : d.cardType === "ARTIFACT"
              ? "⚒"
              : d.cardType === "SPELL"
                ? "ϟ"
                : "◎"}
        </span>
        <small>{sets[d.setId].art.title}</small>
      </div>
      <div className="card-type">
        {d.cardType} <span className={d.rarity.toLowerCase()}>{d.rarity}</span>
      </div>
      <p className="rules">
        {d.rulesText || "A creature ready to make its own history."}
      </p>
      <div className="card-bottom">
        <small>
          {instance
            ? `#${String(instance.serialNumber).padStart(6, "0")}`
            : "TOKEN"}{" "}
          {instance?.lifecycleStatus !== "ALIVE"
            ? instance?.lifecycleStatus
            : ""}
        </small>
        {d.cardType === "CREATURE" && (
          <b>
            {power.attack} / {power.health}
          </b>
        )}
      </div>
      {matchCard && (
        <div className="card-flags">
          {matchCard.tapped ? "Tapped · " : ""}
          {matchCard.sick && d.cardType === "CREATURE"
            ? "Summoning sick · "
            : ""}
          {matchCard.attachedTo ? "Attached" : ""}
          {game?.attackers.includes(matchCard.id) ? "Attacking" : ""}
        </div>
      )}
    </button>
  );
}
