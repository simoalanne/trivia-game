import { countCards, dealFrom, pickCards } from "../src/server/games/deck.ts";
import { act, create, load } from "../src/server/games/store.ts";
import { stream } from "../src/server/games/stream.ts";
// Plays a match of bots only against the model at BOT_BASE_URL and prints how each persona did, to compare models
// and personas. Needs the database and Redis from .env, and a model server.
//
//   bun bots:match [cards=5] [MATCH|TYPE] [persona,persona,...]
//
// The server logs one line per bot turn with the tools it used; "fallback bank" marks a turn the
// model never finished. Each turn's prompts, reasoning, tool calls and timings go to logs/bots.jsonl.
import { personaIds, type PersonaId } from "../src/shared/bots.ts";
import * as rules from "../src/shared/game/rules.ts";
import { anyCard } from "../src/shared/game/settings.ts";
import type { Game } from "../src/shared/game/state.ts";
import type { GameView } from "../src/shared/game/view.ts";

if (!process.env.BOT_BASE_URL) throw new Error("Set BOT_BASE_URL first");

const [cardsArg = "5", openArg = "MATCH", personasArg] = process.argv.slice(2);
const openPlay = openArg === "TYPE" ? "TYPE" : "MATCH";
const seated = (personasArg?.split(",") ?? personaIds).filter((id): id is PersonaId =>
  personaIds.includes(id as PersonaId),
);
const [first, ...rest] = seated;
if (!first || seated.length > 4) throw new Error(`Pick 1 to 4 of ${personaIds.join(", ")}`);

const deck = { ...anyCard, media: ["TEXT" as const], rounds: Number(cardsArg) };
const { code, playerId: host } = await create("eval");
const id = () => crypto.randomUUID();
await act(code, async (g) => rules.setDeck(g, host, deck, await countCards(deck)));
await act(code, (g) => rules.setSettings(g, host, { openPlay, revealSeconds: 2 }));
for (const persona of rest) await act(code, (g) => rules.addBot(g, host, id(), persona));
// The host hands their seat to the first bot and stays on as host, so the game is bots only.
await act(code, (g) => rules.replaceWithBot(g, host, host, id(), first));
await act(code, async (g, now) =>
  rules.start(g, host, await dealFrom(await pickCards(g.deck), 0), now),
);
console.log(
  `${code}: ${seated.join(", ")} on ${process.env.BOT_MODEL || process.env.BOT_BASE_URL}, ${deck.rounds} cards, ${openPlay}`,
);

type Tally = { right: number; wrong: number; banked: number };
const tallies = new Map<string, Tally>();
const counted = new Set<number>();
const started = Date.now();

const tally = (game: GameView) => {
  if (game.phase !== "roundOver" || counted.has(game.roundNumber)) return;
  counted.add(game.roundNumber);
  const of = (player: string) => {
    const found = tallies.get(player) ?? { right: 0, wrong: 0, banked: 0 };
    tallies.set(player, found);
    return found;
  };
  for (const token of game.round.tokens) {
    const outcome = token.outcome;
    if (outcome?.result === "right") of(outcome.by).right += 1;
    if (outcome?.result === "wrong") of(outcome.by).wrong += 1;
  }
  for (const player of game.round.out) of(player).banked += 1;
  console.log(`card ${game.roundNumber} done, ${((Date.now() - started) / 1000).toFixed(0)}s`);
};

// The onlooker's stream is what moves the game: it plays bot turns and deals the next card. It
// ends on its own after a few minutes, so open it again until the match is over.
let last: Game | null = null;
while (last?.phase !== "finished") {
  for await (const event of await stream(code, null, AbortSignal.timeout(600_000))) {
    const data = event.data as { game?: GameView | null };
    if (data.game) tally(data.game);
    if (data.game?.phase === "finished") break;
  }
  last = (await load(code))?.state ?? null;
  if (!last) throw new Error("The game is gone");
}

const final = last;
console.table(
  final.players.map((p) => {
    const t = tallies.get(p.id) ?? { right: 0, wrong: 0, banked: 0 };
    const answered = t.right + t.wrong;
    return {
      bot: `${p.name} (${p.bot})`,
      total: final.totals[p.id] ?? 0,
      right: t.right,
      wrong: t.wrong,
      accuracy: answered ? `${Math.round((t.right / answered) * 100)}%` : "-",
      banked: t.banked,
    };
  }),
);
console.log(`${((Date.now() - started) / 1000).toFixed(0)}s`);
process.exit(0);
