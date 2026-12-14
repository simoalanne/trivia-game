import { personas, type PersonaId } from "../bots.ts";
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
  language: content.language,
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
  if (game.host === id) return;
  member(game, id);
  throw new Rejected("HOST_ONLY");
};

/** Whether `id` belongs in the game: a seated player, or the host watching from outside. */
export const isMember = <T>(game: Game<T>, id: string) =>
  game.host === id || game.players.some((p) => p.id === id);

const requireTurn = <T>(game: Game<T>, id: string): Playing<T> => {
  member(game, id);
  if (game.phase !== "playing" || game.turn !== id) throw new Rejected("NOT_YOUR_TURN");
  return game;
};

// How long a model reasons can't be controlled, so a table with a bot plays without a clock.
const clockFor = (players: Player[], turnSeconds: number, now: number): Clock =>
  turnSeconds && !players.some((p) => p.bot)
    ? { startedAt: now, endsAt: now + turnSeconds * 1000 }
    : null;

const freeSeat = (players: Player[]) =>
  [0, 1, 2, 3].find((seat) => !players.some((p) => p.seat === seat)) ?? 0;

const botName = (players: Player[], persona: PersonaId) => {
  const base = personas[persona].name;
  const taken = (name: string) => players.some((p) => p.name.toLowerCase() === name.toLowerCase());
  let name: string = base;
  for (let n = 2; taken(name); n += 1) name = `${base} ${n}`;
  return name;
};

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

export function addBot(game: Game, id: string, botId: string, persona: PersonaId): Game {
  requireHost(game, id);
  if (game.phase !== "lobby") throw new Rejected("NOT_IN_LOBBY");
  if (game.players.length >= MAX_PLAYERS) throw new Rejected("GAME_FULL");
  const bot = { id: botId, name: botName(game.players, persona), seat: freeSeat(game.players) };
  return { ...game, players: [...game.players, { ...bot, bot: persona }] };
}

/**
 * The host hands a person's seat, the host's own included, to a bot before a card starts. The
 * bot takes over their place in the turn order and their score. A host who hands over their own
 * seat stays host, watching.
 */
export function replaceWithBot(
  game: Game,
  id: string,
  target: string,
  botId: string,
  persona: PersonaId,
): Game {
  requireHost(game, id);
  if (game.phase === "finished") throw new Rejected("GAME_FINISHED");
  if (game.phase === "playing") throw new Rejected("NOT_BETWEEN_ROUNDS");
  const seat = game.players.find((p) => p.id === target && !p.bot);
  if (!seat) throw new Rejected("NOT_IN_GAME");
  const others = game.players.filter((p) => p.id !== target);
  const bot = { id: botId, name: botName(others, persona), seat: seat.seat, bot: persona };
  const players = game.players.map((p) => (p.id === target ? bot : p));
  if (game.phase === "lobby") {
    const ready = game.ready.filter((r) => r !== target);
    return { ...game, players, ready, hostName: target === game.host ? seat.name : game.hostName };
  }
  const rekey = (record: Record<string, number>) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [k === target ? botId : k, v]));
  const tokens = game.round.tokens.map((t) =>
    t.outcome && "by" in t.outcome && t.outcome.by === target
      ? { ...t, outcome: { ...t.outcome, by: botId } }
      : t,
  );
  const out = game.round.out.map((o) => (o === target ? botId : o));
  const round = { ...game.round, tokens, out, points: rekey(game.round.points) };
  return { ...game, players, totals: rekey(game.totals), round };
}

/** The host gets up to watch from the lobby, or sits back down in a free seat. */
export function setWatching(game: Game, id: string, watching: boolean): Game {
  requireHost(game, id);
  if (game.phase !== "lobby") throw new Rejected("NOT_IN_LOBBY");
  const seat = game.players.find((p) => p.id === id);
  if (watching) {
    if (!seat) return game;
    const players = game.players.filter((p) => p.id !== id);
    const ready = game.ready.filter((r) => r !== id);
    return { ...game, players, ready, hostName: seat.name };
  }
  if (seat || !game.hostName) return game;
  const { hostName, ...rest } = game;
  return join(rest, id, hostName);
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
  if (!game.players.length) throw new Rejected("NO_PLAYERS");
  if (!game.players.every((p) => p.bot || game.ready.includes(p.id))) {
    throw new Rejected("NOT_READY");
  }
  if (!deal.card) throw new Rejected("NO_CARDS");
  const { phase, ready, matching, hostName, ...table } = game;
  return {
    ...table,
    phase: "playing",
    queue: deal.queue,
    roundNumber: 1,
    round: toRound(deal.card, game.settings.openPlay),
    totals: Object.fromEntries(game.players.map((p) => [p.id, 0])),
    nextSettings: game.settings,
    turn: game.players[0]?.id ?? game.host,
    clock: clockFor(game.players, game.settings.turnSeconds, now),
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

/**
 * Removes a player, or a host who is only watching. The host's role passes to the next person,
 * never a bot. Returns null when nobody is left to host or play, so the game can be deleted.
 */
export function leave(game: Game, id: string, now: number): Game | null {
  const index = game.players.findIndex((p) => p.id === id);
  if (index === -1) {
    if (game.host !== id) return game;
    const next = game.players.find((p) => !p.bot);
    return next ? { ...game, host: next.id } : null;
  }
  const players = game.players.filter((p) => p.id !== id);
  if (!players.length) return null;
  const successor = [...players.slice(index), ...players.slice(0, index)].find((p) => !p.bot);
  const host = game.host === id ? successor?.id : game.host;
  if (!host) return null;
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
  return { ...game, turn, clock: clockFor(players, game.nextSettings.turnSeconds, now) };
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
    clock: clockFor(game.players, settings.turnSeconds, now),
  };
}
