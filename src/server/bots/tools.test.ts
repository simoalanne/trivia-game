import { describe, expect, test } from "bun:test";

import type { CardContent } from "../../shared/cards.ts";
import { answer, createGame, setReady, setSettings, start } from "../../shared/game/rules.ts";
import type { Game, Playing } from "../../shared/game/state.ts";
import { view, type VisibleToken } from "../../shared/game/view.ts";
import { turn } from "./prompt.ts";
import { buildTools } from "./tools.ts";

const card = {
  kind: "OPEN",
  prompt: "Capitals",
  language: "fi",
  entries: [
    { text: "Sweden", answer: "Tukholma" },
    { text: "Norway", answer: "Oslo" },
    {
      media: {
        kind: "IMAGE",
        url: "https://upload.wikimedia.org/x.jpg",
        alt: "Helsinki Cathedral",
      },
      answer: "Helsinki",
    },
  ],
} as CardContent;

const table = (openPlay: "MATCH" | "TYPE") => {
  let game: Game = createGame("ABCDEF", { id: "ann", name: "ann" }, 1);
  game = setSettings(game, "ann", { openPlay });
  game = start(
    setReady(game, "ann", true),
    "ann",
    { queue: [1], card: { id: 1, content: card } },
    0,
  );
  const oslo = (game as Playing).round.tokens.findIndex((t) => t.answer === "Oslo");
  return answer(game, "ann", oslo, "Oslo", 1) as Playing;
};

const toolsFor = (game: Playing) =>
  buildTools(view(game) as Playing<VisibleToken>, "ann", {
    move: () => Promise.resolve(),
    activity: () => Promise.resolve(),
  });

const run = (tool: { execute?: unknown }) =>
  (tool.execute as (args: unknown) => Promise<unknown>)({});

describe("bot tools", () => {
  test("tell the model nothing a player can't see: no unanswered answer or image description", async () => {
    const game = table("TYPE");
    const seen = view(game) as Playing<VisibleToken>;
    const scores = toolsFor(game).tools.find((t) => t.name === "check_scores");
    const said = turn(seen, "ann") + JSON.stringify(await run(scores ?? {}));
    expect(said).toContain("Capitals");
    expect(said).toContain("= Oslo");
    for (const hidden of ["Tukholma", "Helsinki", "Cathedral"]) expect(said).not.toContain(hidden);
  });

  test("offer exactly the choices players see, or free text when they type", () => {
    const answerSchema = (game: Playing) => {
      const tool = toolsFor(game).tools.find((t) => t.name === "answer") as {
        inputSchema: { safeParse: (v: unknown) => { success: boolean } };
      };
      const open = game.round.tokens.findIndex((t) => !t.outcome);
      return (given: string) =>
        tool.inputSchema.safeParse({ index: open, answer: given, confidence: 50 }).success;
    };
    const match = answerSchema(table("MATCH"));
    expect(match("Tukholma")).toBe(true);
    expect(match("Oslo")).toBe(false);
    expect(match("Stockholm")).toBe(false);
    expect(answerSchema(table("TYPE"))("Stockholm")).toBe(true);
  });
});
