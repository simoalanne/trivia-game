import type { Game, Outcome, Player, Token } from "./state.ts";

export type VisibleToken = {
  text: string | null;
  media: { kind: "IMAGE" | "AUDIO"; url: string; alt: string | null } | null;
  answer: string | null;
  note: string | null;
  outcome: Outcome;
};

/** What every player sees: the game with unanswered answers hidden. */
export type GameView = Game<VisibleToken>;

const hide = (token: Token, reveal: boolean): VisibleToken => {
  const shown = reveal || token.outcome !== null;
  return {
    text: token.text ?? null,
    media: token.media
      ? { kind: token.media.kind, url: token.media.url, alt: shown ? token.media.alt : null }
      : null,
    answer: shown ? token.answer : null,
    note: shown ? (token.note ?? null) : null,
    outcome: token.outcome,
  };
};

export function view(game: Game): GameView {
  if (game.phase === "lobby") return game;
  const { round } = game;
  const reveal = game.phase !== "playing";
  const needed = new Set(round.tokens.filter((t) => !t.outcome).map((t) => t.answer));
  return {
    ...game,
    round: {
      ...round,
      choices: round.dropExhausted
        ? (round.choices?.filter((choice) => needed.has(choice)) ?? null)
        : round.choices,
      tokens: round.tokens.map((token) => hide(token, reveal)),
    },
  };
}

export type Standing = Player & {
  host: boolean;
  ready: boolean;
  total: number;
  points: number;
  out: boolean;
};

/** Each player with what the board shows about them right now. */
export function standings<T>(game: Game<T>): Standing[] {
  return game.players.map((p) => ({
    ...p,
    host: p.id === game.host,
    ready: game.phase !== "lobby" || Boolean(p.bot) || game.ready.includes(p.id),
    total: game.phase === "lobby" ? 0 : (game.totals[p.id] ?? 0),
    points: game.phase === "playing" ? (game.round.points[p.id] ?? 0) : 0,
    out: game.phase !== "lobby" && game.round.out.includes(p.id),
  }));
}
