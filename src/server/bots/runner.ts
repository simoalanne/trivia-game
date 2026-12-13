import * as rules from "../../shared/game/rules.ts";
import type { Game, Player } from "../../shared/game/state.ts";
import { act, claim } from "../games/store.ts";

// A move any sooner lands before onlookers have seen the turn arrive.
const MIN_TURN_MS = 1200;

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

async function playTurn(code: string, game: Game, bot: Player) {
  const move = moveFor(code, game);
  await Bun.sleep(MIN_TURN_MS);
  await move((g, now) => rules.bank(g, bot.id, now));
}

/** Plays the turn if it's a bot's, once across every stream and server that sees it. */
export function playBotTurn(code: string, game: Game) {
  const key = turnKey(game);
  const bot = game.phase === "playing" && game.players.find((p) => p.id === game.turn && p.bot);
  if (!key || !bot) return;
  void claim(`bot:${code}:${key}`)
    .then((won) => (won ? playTurn(code, game, bot) : undefined))
    .catch((error: unknown) => console.error(`bot ${bot.name} in ${code}`, error));
}
