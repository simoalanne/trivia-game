import type { CardContent } from "../cards.ts";
import { matches } from "./answers.ts";
import { Rejected } from "./rejections.ts";
import { anyCard, type Deck, type Settings } from "./settings.ts";
import {
  MAX_PLAYERS,
  type Clock,
  type Finished,
  type Game,
  type Lobby,
  type Player,
  type Playing,
  type Round,
  type RoundOver,
} from "./state.ts";

export type Deal = { queue: number[]; card: { id: number; content: CardContent } | null };

const defaultSettings: Settings = {
  turnSeconds: 20,
  targetScore: 0,
  revealSeconds: 4,
  openPlay: "MATCH",
};

const shuffle = <T>(items: T[]) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
};

const roundChoices = (card: CardContent, openPlay: Settings["openPlay"]) => {
  if (card.kind === "ORDER") return card.entries.map((_, index) => String(index + 1));
  const { compare } = new Intl.Collator(card.language, { numeric: true });
  if (card.kind === "CHOICES") return [...card.choices].sort(compare);
  return openPlay === "MATCH"
    ? [...new Set(card.entries.map((e) => e.answer))].sort(compare)
    : null;
};

const toRound = (
  { id, content }: NonNullable<Deal["card"]>,
  openPlay: Settings["openPlay"],
): Round => ({
  cardId: id,
  prompt: content.prompt,
  choices: roundChoices(content, openPlay),
  // With 2-4 shared choices, dropping one would give away the rest.
  dropExhausted: content.kind !== "CHOICES",
  tokens: shuffle(content.entries).map(({ text, media, answer, note }) => ({
    text,
    media,
    answer,
    note,
    outcome: null,
  })),
  points: {},
  out: [],
});

const member = <T>(game: Game<T>, id: string) => {
  const found = game.players.find((p) => p.id === id);
  if (!found) throw new Rejected("NOT_IN_GAME");
  return found;
};

const requireHost = <T>(game: Game<T>, id: string) => {
  member(game, id);
  if (game.host !== id) throw new Rejected("HOST_ONLY");
};

const requireTurn = <T>(game: Game<T>, id: string): Playing<T> => {
  member(game, id);
  if (game.phase !== "playing" || game.turn !== id) throw new Rejected("NOT_YOUR_TURN");
  return game;
};

const clockFor = (turnSeconds: number, now: number): Clock =>
  turnSeconds ? { startedAt: now, endsAt: now + turnSeconds * 1000 } : null;

const freeSeat = (players: Player[]) =>
  [0, 1, 2, 3].find((seat) => !players.some((p) => p.seat === seat)) ?? 0;

export function createGame(code: string, host: { id: string; name: string }, matching: number) {
  const game: Lobby = {
    code,
    phase: "lobby",
    players: [{ ...host, seat: 0 }],
    host: host.id,
    settings: defaultSettings,
    deck: anyCard,
    ready: [],
    matching,
  };
  return game;
}

export function join(game: Game, id: string, name: string): Game {
  if (game.phase === "finished") throw new Rejected("GAME_FINISHED");
  if (game.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    throw new Rejected("NAME_TAKEN");
  }
  if (game.players.length >= MAX_PLAYERS) throw new Rejected("GAME_FULL");
  const players = [...game.players, { id, name, seat: freeSeat(game.players) }];
  if (game.phase === "lobby") return { ...game, players };
  const totals = { ...game.totals, [id]: 0 };
  return { ...game, players, totals, round: { ...game.round, out: [...game.round.out, id] } };
}

export function setReady<T>(game: Game<T>, id: string, ready: boolean): Game<T> {
  member(game, id);
  if (game.phase !== "lobby") throw new Rejected("NOT_IN_LOBBY");
  const others = game.ready.filter((r) => r !== id);
  return { ...game, ready: ready ? [...others, id] : others };
}

export function setSettings<T>(game: Game<T>, id: string, change: Partial<Settings>): Game<T> {
  requireHost(game, id);
  if (game.phase === "finished") throw new Rejected("GAME_FINISHED");
  if (game.phase === "lobby") return { ...game, settings: { ...game.settings, ...change } };
  return { ...game, nextSettings: { ...game.nextSettings, ...change } };
}

export function setDeck<T>(game: Game<T>, id: string, deck: Deck, matching: number): Game<T> {
  requireHost(game, id);
  if (game.phase !== "lobby") throw new Rejected("NOT_IN_LOBBY");
  return { ...game, deck, matching };
}

export function start(game: Game, id: string, deal: Deal, now: number): Game {
  requireHost(game, id);
  if (game.phase !== "lobby") throw new Rejected("NOT_IN_LOBBY");
  if (!game.players.every((p) => game.ready.includes(p.id))) throw new Rejected("NOT_READY");
  if (!deal.card) throw new Rejected("NO_CARDS");
  const { phase, ready, matching, ...table } = game;
  return {
    ...table,
    phase: "playing",
    queue: deal.queue,
    roundNumber: 1,
    round: toRound(deal.card, game.settings.openPlay),
    totals: Object.fromEntries(game.players.map((p) => [p.id, 0])),
    nextSettings: game.settings,
    turn: game.players[0]?.id ?? game.host,
    clock: clockFor(game.settings.turnSeconds, now),
  };
}

export function answer(game: Game, id: string, index: number, given: string, now: number) {
  const playing = requireTurn(game, id);
  const { round } = playing;
  const token = round.tokens[index];
  if (!token || token.outcome) throw new Rejected("TOKEN_TAKEN");
  const right = matches(token.answer, given);
  const outcome = { result: right ? "right" : "wrong", by: id } as const;
  const tokens = round.tokens.map((t, i) => (i === index ? { ...t, outcome } : t));
  const points = { ...round.points, [id]: right ? (round.points[id] ?? 0) + 1 : 0 };
  return advance({ ...playing, round: { ...round, tokens, points } }, now);
}

export function bank(game: Game, id: string, now: number) {
  const playing = requireTurn(game, id);
  return advance({ ...playing, round: { ...playing.round, out: [...playing.round.out, id] } }, now);
}

/** Removes a player. Returns null when nobody is left, so the game can be deleted. */
export function leave(game: Game, id: string, now: number): Game | null {
  const index = game.players.findIndex((p) => p.id === id);
  if (index === -1) return game;
  const players = game.players.filter((p) => p.id !== id);
  const next = players[index % players.length];
  if (!next) return null;
  const host = game.host === id ? next.id : game.host;
  if (game.phase === "lobby") {
    return { ...game, players, host, ready: game.ready.filter((r) => r !== id) };
  }
  if (game.phase !== "playing") return { ...game, players, host };
  const round = { ...game.round, out: game.round.out.filter((o) => o !== id) };
  const left = { ...game, players, host, round };
  return game.turn === id ? advance(left, now, index - 1) : left;
}

/** The host removes another player, as if they had left. Kicking yourself changes nothing. */
export function kick(game: Game, id: string, target: string, now: number): Game {
  requireHost(game, id);
  // Never null: the host stays.
  return target === id ? game : (leave(game, target, now) ?? game);
}

function advance(
  game: Playing,
  now: number,
  from = game.players.findIndex((p) => p.id === game.turn),
): Game {
  const { players, round } = game;
  const active = players.filter((p) => !round.out.includes(p.id));
  if (round.tokens.every((t) => t.outcome) || active.length === 0) return endRound(game, now);
  let turn = game.turn;
  for (let step = 1; step <= players.length; step += 1) {
    const next = players[(from + step) % players.length];
    if (next && !round.out.includes(next.id)) {
      turn = next.id;
      break;
    }
  }
  // The turn timer is the one setting that can't wait for the next round: it's how a host stops the clock.
  return { ...game, turn, clock: clockFor(game.nextSettings.turnSeconds, now) };
}

function endRound(game: Playing, now: number): RoundOver {
  const { phase, turn, clock, ...match } = game;
  const totals = { ...game.totals };
  for (const p of game.players) totals[p.id] = (totals[p.id] ?? 0) + (game.round.points[p.id] ?? 0);
  const tokens = game.round.tokens.map((t) =>
    t.outcome ? t : { ...t, outcome: { result: "missed" } as const },
  );
  return {
    ...match,
    phase: "roundOver",
    round: { ...game.round, tokens },
    totals,
    revealEndsAt: now + game.settings.revealSeconds * 1000,
  };
}

const finish = ({ phase, nextSettings, revealEndsAt, ...match }: RoundOver): Finished => ({
  ...match,
  phase: "finished",
});

const matchOver = (game: RoundOver) => {
  const target = game.nextSettings.targetScore;
  const reached = target > 0 && game.players.some((p) => (game.totals[p.id] ?? 0) >= target);
  return reached || game.roundNumber >= game.queue.length;
};

export function nextDeadline<T>(game: Game<T>) {
  if (game.phase === "roundOver") return game.revealEndsAt;
  if (game.phase === "playing" && game.clock && "endsAt" in game.clock) return game.clock.endsAt;
  return null;
}

/** Whether the next card has to be dealt before the game can go on. */
export const wantsCard = (game: Game, now: number): game is RoundOver =>
  game.phase === "roundOver" && now >= game.revealEndsAt && !matchOver(game);

/** Applies a passed deadline: a turn running out, or the last reveal ending. */
export function expire(game: Game, now: number): Game {
  const deadline = nextDeadline(game);
  if (deadline === null || now < deadline) return game;
  if (game.phase === "roundOver") return matchOver(game) ? finish(game) : game;
  if (game.phase !== "playing") return game;
  return advance({ ...game, round: { ...game.round, out: [...game.round.out, game.turn] } }, now);
}

export function nextRound(game: RoundOver, deal: Deal, now: number): Game {
  if (!deal.card) return finish({ ...game, queue: deal.queue });
  const { phase, revealEndsAt, ...match } = game;
  const settings = game.nextSettings;
  const roundNumber = game.roundNumber + 1;
  return {
    ...match,
    phase: "playing",
    settings,
    queue: deal.queue,
    roundNumber,
    round: toRound(deal.card, settings.openPlay),
    turn: game.players[(roundNumber - 1) % game.players.length]?.id ?? game.host,
    clock: clockFor(settings.turnSeconds, now),
  };
}
