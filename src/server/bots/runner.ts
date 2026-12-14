import type { Game } from "../../shared/game/state.ts";
import { act, claim } from "../games/store.ts";
import { playTurn } from "./agent.ts";

/** Names one turn: every move answers a token or sits the mover out, so no two turns share it. */
const turnKey = (game: Game) =>
  game.phase === "playing"
    ? `${game.roundNumber}:${game.round.tokens.filter((t) => t.outcome).length}:${game.turn}`
    : null;

/** Applies a bot's move only while it is still the turn the bot was asked to play. */
const moveFor = (code: string, game: Game) => (fn: (game: Game, now: number) => Game) => {
  const key = turnKey(game);
  return act(code, (current, now) => (turnKey(current) === key ? fn(current, now) : current));
};

/** Plays the turn if it's a bot's, once across every stream and server that sees it. */
export function playBotTurn(code: string, game: Game) {
  const key = turnKey(game);
  if (game.phase !== "playing" || !key) return;
  const player = game.players.find((p) => p.id === game.turn);
  const persona = player?.bot;
  if (!player || !persona) return;
  void claim(`bot:${code}:${key}`)
    .then((won) =>
      won ? playTurn(code, game, { ...player, bot: persona }, moveFor(code, game)) : undefined,
    )
    .catch((error: unknown) => console.error(`bot ${player.name} in ${code}`, error));
}
