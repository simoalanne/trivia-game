import { describe, expect, test } from "bun:test";

import type { CardContent } from "../cards.ts";
import { Rejected, type Rejection } from "./rejections.ts";
import {
  addBot,
  answer,
  bank,
  createGame,
  expire,
  join,
  kick,
  leave,
  nextRound,
  replaceWithBot,
  setDeck,
  setReady,
  setSettings,
  setWatching,
  start,
  wantsCard,
  type Deal,
} from "./rules.ts";
import { anyCard } from "./settings.ts";
import type { Game, Playing, RoundOver } from "./state.ts";
import { standings, view } from "./view.ts";

const content = (size = 3, extra: Partial<CardContent> = {}) =>
  ({
    kind: "OPEN",
    prompt: "Capitals",
    language: "en",
    entries: Array.from({ length: size }, (_, i) => ({ text: `Q${i}`, answer: `A${i}` })),
    ...extra,
  }) as CardContent;

const deal = (size = 3, queue = [1, 2, 3]): Deal => ({
  queue,
  card: { id: 1, content: content(size) },
});

const noCard: Deal = { queue: [], card: null };

const rejects = (fn: () => unknown, reason: Rejection) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(Rejected);
    expect((error as Rejected).reason).toBe(reason);
    return;
  }
  throw new Error(`Expected ${reason}`);
};

const lobby = (...names: string[]) => {
  const [first = "ann", ...rest] = names;
  return rest.reduce(
    (game, name) => join(game, name, name),
    createGame("ABCDEF", { id: first, name: first }, 1) as Game,
  );
};

const ready = (game: Game) =>
  game.players.reduce((current, p) => setReady(current, p.id, true), game);

const playing = (names = ["ann", "ben"], size = 3, queue = [1, 2, 3]) => {
  const game = lobby(...names);
  return start(ready(game), game.host, deal(size, queue), 0) as Playing;
};

const at = (game: Game, answerText: string) => {
  if (game.phase === "lobby") throw new Error("No round yet");
  return game.round.tokens.findIndex((t) => t.answer === answerText);
};

const reply = (game: Game, id: string, answerText: string, given: string, now: number) =>
  answer(game, id, at(game, answerText), given, now);

const roundOver = (game: Playing, now = 2) => {
  let current: Game = game;
  while (current.phase === "playing") current = bank(current, current.turn, now);
  return current as RoundOver;
};

describe("lobby", () => {
  test("names are unique and games hold four players", () => {
    const game = lobby("ann", "ben", "cid", "dee");
    rejects(() => join(game, "x", "ANN"), "NAME_TAKEN");
    rejects(() => join(game, "eve", "eve"), "GAME_FULL");
    expect(game.players.map((p) => p.seat)).toEqual([0, 1, 2, 3]);
  });

  test("only the host starts, once everyone is ready", () => {
    const game = setReady(lobby("ann", "ben"), "ann", true);
    rejects(() => start(game, "ben", deal(), 0), "HOST_ONLY");
    rejects(() => start(game, "ann", deal(), 0), "NOT_READY");
    const all = setReady(game, "ben", true);
    rejects(() => start(all, "ann", noCard, 0), "NO_CARDS");
    const started = start(all, "ann", deal(), 0);
    expect(started.phase).toBe("playing");
    expect((started as Playing).turn).toBe("ann");
  });

  test("a player joining mid-round waits for the next card", () => {
    const game = join(playing(), "cid", "cid") as Playing;
    expect(game.round.out).toEqual(["cid"]);
    expect(standings(game).find((p) => p.id === "cid")?.out).toBe(true);
  });

  test("the host watches from the lobby and sits back down under the same name", () => {
    const game = setWatching(setReady(lobby("ann", "ben"), "ann", true), "ann", true);
    expect(game.host).toBe("ann");
    expect(game.players.map((p) => p.id)).toEqual(["ben"]);
    rejects(() => setWatching(game, "ben", true), "HOST_ONLY");
    const back = setWatching(game, "ann", false);
    expect(back.players.map((p) => [p.name, p.seat])).toEqual([
      ["ben", 1],
      ["ann", 0],
    ]);
    expect(standings(back).find((p) => p.id === "ann")?.ready).toBe(false);
    rejects(() => setWatching(playing(), "ann", true), "NOT_IN_LOBBY");
  });

  test("a watching host can start once someone has a seat", () => {
    const alone = setWatching(lobby("ann"), "ann", true);
    rejects(() => start(alone, "ann", deal(), 0), "NO_PLAYERS");
    const started = start(addBot(alone, "ann", "bot", "steady"), "ann", deal(), 0) as Playing;
    expect(started.turn).toBe("bot");
    expect("hostName" in started).toBe(false);
  });

  test("changes never mutate the game they start from", () => {
    const game = lobby("ann");
    const next = join(game, "ben", "ben");
    expect(game.players).toHaveLength(1);
    expect(next.players).toHaveLength(2);
  });
});

describe("turns", () => {
  test("a right answer scores, a wrong one wipes the round points", () => {
    let game: Game = playing(["ann", "ben"], 6);
    game = reply(game, "ann", "A0", " a0 ", 1);
    game = reply(game, "ben", "A1", "nope", 2);
    game = reply(game, "ann", "A2", "A2", 3);
    expect((game as Playing).round.points).toEqual({ ann: 2, ben: 0 });
    game = reply(game, "ben", "A3", "A3", 4);
    game = reply(game, "ann", "A4", "wrong", 5);
    expect((game as Playing).round.points.ann).toBe(0);
    rejects(() => reply(game, "ben", "A0", "A0", 6), "TOKEN_TAKEN");
  });

  test("tokens record who settled them and how", () => {
    const game = reply(playing(), "ann", "A0", "A0", 1);
    expect(game.phase === "playing" && game.round.tokens[at(game, "A0")]?.outcome).toEqual({
      result: "right",
      by: "ann",
    });
  });

  test("only the current player acts, and banked players are skipped", () => {
    let game: Game = playing(["ann", "ben", "cid"], 6);
    rejects(() => bank(game as Playing, "ben", 0), "NOT_YOUR_TURN");
    game = bank(game as Playing, "ann", 1);
    expect((game as Playing).turn).toBe("ben");
    game = reply(game, "ben", "A0", "A0", 2);
    expect((game as Playing).turn).toBe("cid");
    game = reply(game, "cid", "A1", "A1", 3);
    expect((game as Playing).turn).toBe("ben");
  });

  test("an answered token can't be answered again", () => {
    const game = reply(playing(["ann", "ben"], 6), "ann", "A0", "A0", 1);
    rejects(() => answer(game, "ben", at(game, "A0"), "A0", 2), "TOKEN_TAKEN");
  });

  test("the round ends when every token is answered, adding points to totals", () => {
    let game: Game = playing(["ann", "ben"], 2);
    game = reply(game, "ann", "A0", "A0", 1);
    game = reply(game, "ben", "A1", "A1", 2);
    expect(game.phase).toBe("roundOver");
    expect((game as RoundOver).totals).toEqual({ ann: 1, ben: 1 });
    expect((game as RoundOver).revealEndsAt).toBe(2 + game.settings.revealSeconds * 1000);
  });

  test("the round ends when everyone banks, revealing the rest as missed", () => {
    const game = roundOver(playing());
    expect(game.phase).toBe("roundOver");
    expect(game.round.tokens.every((t) => t.outcome?.result === "missed")).toBe(true);
  });
});

describe("deadlines", () => {
  test("a timed-out player sits out the round and the turn passes", () => {
    const game = playing();
    const endsAt = (game.clock as { endsAt: number }).endsAt;
    expect(expire(game, endsAt - 1)).toBe(game);
    const next = expire(game, endsAt) as Playing;
    expect(next.round.out).toEqual(["ann"]);
    expect(next.turn).toBe("ben");
    expect(standings(next)[0]?.out).toBe(true);
  });

  test("after the round the next card is dealt, or the game finishes", () => {
    const over = roundOver(playing());
    expect(wantsCard(over, 1)).toBe(false);
    expect(wantsCard(over, 2 + over.settings.revealSeconds * 1000)).toBe(true);
    const second = nextRound(over, { queue: [1, 2, 3], card: { id: 2, content: content() } }, 5000);
    expect(second.phase).toBe("playing");
    const next = second as Playing;
    expect(next.round.out).toEqual([]);
    expect(next.roundNumber).toBe(2);
    expect(next.turn).toBe("ben");
    const finished = nextRound(roundOver(next, 6000), noCard, 9000);
    expect(finished.phase).toBe("finished");
    if (finished.phase !== "finished") return;
    expect(finished.round.cardId).toBe(2);
  });

  test("the game finishes once the queue is played through", () => {
    const over = roundOver(playing(["ann", "ben"], 3, [1]));
    const at = 2 + over.settings.revealSeconds * 1000;
    expect(wantsCard(over, at)).toBe(false);
    expect(expire(over, at - 1)).toBe(over);
    expect(expire(over, at).phase).toBe("finished");
  });

  test("only the host picks the deck, and its size comes from the lobby", () => {
    const game = lobby("ann", "ben");
    const deck = { ...anyCard, tags: ["Art"], rounds: 5 };
    rejects(() => setDeck(game, "ben", deck, 9), "HOST_ONLY");
    const picked = setDeck(game, "ann", deck, 9);
    expect(picked).toMatchObject({ deck, matching: 9 });
    const started = start(ready(picked), "ann", deal(3, [7, 8, 9, 10, 11]), 0);
    expect(started.phase === "playing" && started.deck).toEqual(deck);
  });

  test("reaching the target score ends the game once the round is over", () => {
    let game: Game = setSettings(playing(), "ann", { targetScore: 2 });
    game = reply(game, "ann", "A0", "A0", 1);
    game = reply(game, "ben", "A1", "A1", 2);
    game = reply(game, "ann", "A2", "A2", 3);
    expect(game.phase).toBe("roundOver");
    const endsAt = (game as RoundOver).revealEndsAt;
    expect(expire(game, endsAt).phase).toBe("finished");
  });

  test("points not yet banked do not reach the target", () => {
    let game: Game = setSettings(playing(["ann", "ben"], 4), "ann", { targetScore: 2 });
    game = reply(game, "ann", "A0", "A0", 1);
    game = reply(game, "ben", "A1", "A1", 2);
    game = reply(game, "ann", "A2", "A2", 3);
    expect(game.phase).toBe("playing");
    expect(expire(game, 4)).toBe(game);
  });

  test("settings changed during play apply only from the next round", () => {
    const game = playing();
    rejects(() => setSettings(game, "ben", { revealSeconds: 10 }), "HOST_ONLY");
    let current: Game = setSettings(game, "ann", { revealSeconds: 10 });
    current = bank(current as Playing, "ann", 1);
    current = bank(current as Playing, "ben", 2);
    const over = current as RoundOver;
    expect(over.revealEndsAt).toBe(2 + 4000);
    const next = nextRound(
      over,
      { queue: [1, 2, 3], card: { id: 2, content: content() } },
      5000,
    ) as Playing;
    expect(next.settings.revealSeconds).toBe(10);
  });

  test("a new turn timer applies from the next turn, so no timer stops the clock", () => {
    const game = playing();
    const endsAt = (game.clock as { endsAt: number }).endsAt;
    const changed = setSettings(game, "ann", { turnSeconds: 0 }) as Playing;
    expect(changed.clock).toEqual(game.clock);
    expect((bank(changed, "ann", 1) as Playing).clock).toBeNull();
    const longer = setSettings(game, "ann", { turnSeconds: 60 }) as Playing;
    expect((expire(longer, endsAt) as Playing).clock).toEqual({
      startedAt: endsAt,
      endsAt: endsAt + 60_000,
    });
  });

  test("the first turn gets the same time as every other turn", () => {
    const game = playing();
    expect(game.clock).toEqual({ startedAt: 0, endsAt: game.settings.turnSeconds * 1000 });
  });

  test("no timer means no deadline", () => {
    const game = lobby("ann");
    const set = setSettings(game, "ann", { turnSeconds: 0 });
    const started = start(ready(set), "ann", deal(), 0) as Playing;
    expect(started.clock).toBeNull();
  });
});

describe("leaving", () => {
  test("leaving on your turn passes it on and hands over the host", () => {
    const game = leave(playing(["ann", "ben", "cid"]), "ann", 1) as Playing;
    expect(game.turn).toBe("ben");
    expect(game.host).toBe("ben");
    expect(standings(game)[0]?.host).toBe(true);
  });

  test("a host leaving hands hosting to the next seat", () => {
    const game = leave(lobby("ann", "ben", "cid"), "ann", 0) as Game;
    expect(game.host).toBe("ben");
    expect(leave(game, "ben", 0)?.host).toBe("cid");
  });

  test("a non-host leaving keeps the host and forgets their readiness", () => {
    const game = leave(ready(lobby("ann", "ben", "cid")), "ben", 0) as Game;
    expect(game.host).toBe("ann");
    expect(game.phase === "lobby" && game.ready).toEqual(["ann", "cid"]);
  });

  test("only the host kicks, never themselves, and a kicked player's turn passes on", () => {
    const game = playing(["ann", "ben", "cid"]);
    rejects(() => kick(game, "ben", "cid", 1), "HOST_ONLY");
    expect(kick(game, "ann", "ann", 1)).toBe(game);
    const turned = bank(game, "ann", 1) as Playing;
    const kicked = kick(turned, "ann", "ben", 2) as Playing;
    expect(kicked.players.map((p) => p.id)).toEqual(["ann", "cid"]);
    expect(kicked.turn).toBe("cid");
  });

  test("the last player leaving returns null", () => {
    expect(leave(lobby("ann"), "ann", 0)).toBeNull();
    expect(leave(playing(["ann"]), "ann", 1)).toBeNull();
  });
});

describe("view", () => {
  test("hides unanswered answers while playing and reveals them after the round", () => {
    const game = reply(playing(), "ann", "A0", "A0", 1);
    const answers = (g: Game) => {
      const v = view(g);
      return v.phase === "lobby" ? [] : v.round.tokens.map((t) => t.answer);
    };
    expect(answers(game).filter((a) => a === null)).toHaveLength(2);
    expect(answers(game)).toContain("A0");
    const over = roundOver(game as Playing, 2);
    expect(answers(over).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([
      "A0",
      "A1",
      "A2",
    ]);
  });
});

describe("rounds", () => {
  const entries = (answers: string[]) =>
    answers.map((answer, index) => ({ text: `Entry ${index}`, answer }));

  const choicesOf = (card: CardContent, openPlay: "MATCH" | "TYPE") => {
    const game = setSettings(lobby("ann"), "ann", { openPlay });
    const started = start(ready(game), "ann", { queue: [1], card: { id: 1, content: card } }, 0);
    return (view(started) as Playing).round.choices;
  };

  test("open cards show their answers once each to pick from, or none to type", () => {
    const card = content(3, { entries: entries(["Sweden", "Sweden", "Finland"]) });
    expect(choicesOf(card, "MATCH")).toEqual(["Finland", "Sweden"]);
    expect(choicesOf(card, "TYPE")).toBeNull();
  });

  test("choices cards always show their choices", () => {
    const card = content(4, {
      kind: "CHOICES",
      choices: ["Yes", "No"],
      entries: entries(["Yes", "No", "Yes", "No"]),
    });
    expect(choicesOf(card, "TYPE")).toEqual(["No", "Yes"]);
  });

  test("order cards drop each rank once its entry is settled", () => {
    const card = content(3, { kind: "ORDER", entries: entries(["2", "1", "3"]) });
    const game = start(
      ready(lobby("ann")),
      "ann",
      { queue: [1], card: { id: 1, content: card } },
      0,
    );
    expect((view(game) as Playing).round.choices).toEqual(["1", "2", "3"]);
    const after = reply(game, "ann", "2", "3", 1);
    expect((view(after) as Playing).round.choices).toEqual(["1", "3"]);
  });

  test("open cards keep an answer to pick until no entry still needs it", () => {
    const card = content(3, { entries: entries(["Sweden", "Sweden", "Finland"]) });
    const game = start(
      ready(lobby("ann")),
      "ann",
      { queue: [1], card: { id: 1, content: card } },
      0,
    );
    const choices = (g: Game) => (view(g) as Playing).round.choices;
    const [first = -1, second = -1] = (game as Playing).round.tokens.flatMap((t, i) =>
      t.answer === "Sweden" ? [i] : [],
    );

    const finland = reply(game, "ann", "Finland", "Finland", 1);
    expect(choices(finland)).toEqual(["Sweden"]);
    const oneSwede = answer(finland, "ann", first, "Sweden", 1);
    expect(choices(oneSwede)).toEqual(["Sweden"]);
    const bothSwedes = answer(oneSwede, "ann", second, "Sweden", 1);
    expect(choices(bothSwedes)).toEqual([]);
  });
});

describe("bots", () => {
  const withBot = (...names: string[]) => addBot(lobby(...names), "ann", "bot", "gambler");

  test("only the host adds bots, in the lobby, to a free seat with a name of their own", () => {
    const game = addBot(withBot("ann", "Rex"), "ann", "bot2", "gambler");
    expect(game.players.map((p) => [p.name, p.seat])).toEqual([
      ["ann", 0],
      ["Rex", 1],
      ["Rex 2", 2],
      ["Rex 3", 3],
    ]);
    rejects(() => addBot(game, "ann", "bot3", "steady"), "GAME_FULL");
    rejects(() => addBot(lobby("ann", "ben"), "ben", "bot", "steady"), "HOST_ONLY");
    rejects(() => addBot(playing(), "ann", "bot", "steady"), "NOT_IN_LOBBY");
  });

  test("bots are always ready, and a table with a bot plays without a clock", () => {
    const game = start(setReady(withBot("ann"), "ann", true), "ann", deal(), 0) as Playing;
    expect(game.clock).toBeNull();
    expect(game.settings.turnSeconds).toBeGreaterThan(0);
    const after = bank(game, "ann", 1) as Playing;
    expect(after.turn).toBe("bot");
    expect(after.clock).toBeNull();
  });

  test("a bot takes over a seat between cards, with its place in turn and its score", () => {
    const game = reply(playing(["ann", "ben"]), "ann", "A0", "A0", 1);
    rejects(() => replaceWithBot(game, "ann", "ben", "bot", "steady"), "NOT_BETWEEN_ROUNDS");
    const over = roundOver(game as Playing);
    const replaced = replaceWithBot(over, "ann", "ann", "bot", "steady") as RoundOver;
    expect(replaced.players.map((p) => [p.id, p.seat])).toEqual([
      ["bot", 0],
      ["ben", 1],
    ]);
    expect(replaced.totals).toEqual({ bot: 1, ben: 0 });
    expect(
      replaced.round.tokens.some((t) => t.outcome && "by" in t.outcome && t.outcome.by === "ann"),
    ).toBe(false);
    rejects(() => replaceWithBot(replaced, "ann", "bot", "bot2", "steady"), "NOT_IN_GAME");
    rejects(() => replaceWithBot(over, "ben", "ann", "bot", "steady"), "HOST_ONLY");
  });

  test("a host who hands over their seat stays host, watching", () => {
    const game = replaceWithBot(lobby("ann", "ben"), "ann", "ann", "bot", "steady");
    expect(game.host).toBe("ann");
    expect(game.players.some((p) => p.id === "ann")).toBe(false);
    expect(setSettings(game, "ann", { targetScore: 5 }).settings.targetScore).toBe(5);
    rejects(() => setReady(game, "ann", true), "NOT_IN_GAME");
  });

  test("hosting passes to a person, never a bot, and a game of only bots ends", () => {
    const game = join(addBot(lobby("ann"), "ann", "bot", "steady"), "ben", "ben");
    expect(leave(game, "ann", 0)?.host).toBe("ben");
    expect(leave(withBot("ann"), "ann", 0)).toBeNull();
    const watching = replaceWithBot(lobby("ann", "ben"), "ann", "ann", "bot", "steady");
    expect(leave(watching, "ann", 0)?.host).toBe("ben");
    expect(leave(replaceWithBot(lobby("ann"), "ann", "ann", "bot", "steady"), "ann", 0)).toBeNull();
  });
});
