import { toolDefinition } from "@tanstack/ai";
import * as z from "zod";

import * as rules from "../../shared/game/rules.ts";
import type { Game, Playing } from "../../shared/game/state.ts";
import { standings, type VisibleToken } from "../../shared/game/view.ts";
import { ActionRejected } from "../games/store.ts";
import { languageNames } from "./prompt.ts";

export type Effects = {
  /** Applies the bot's move, unless the turn has moved on. */
  move: (fn: (game: Game, now: number) => Game) => Promise<unknown>;
  /** Shows the table which entry the bot is looking at. */
  highlight: (index: number) => Promise<unknown>;
  /** Shows the table which tool the bot is using. */
  activity: (step: string, confidence?: number) => Promise<unknown>;
};

const label = (token: VisibleToken) => token.text ?? `[${token.media?.kind.toLowerCase()}]`;

/**
 * The tools for one bot turn. They see only what every player sees (`GameView`'s tokens), never
 * the game itself, so no tool can hand the model an answer that isn't revealed yet.
 */
export function buildTools(game: Playing<VisibleToken>, me: string, fx: Effects) {
  const { round } = game;
  const open = round.tokens.flatMap((t, i) => (t.outcome ? [] : [i]));
  const steps: string[] = [];
  const step = (name: string, confidence?: number) => {
    steps.push(name);
    // Onlookers can do without one, so it never holds up the turn.
    void fx.activity(name.replace(/\(.*/, ""), confidence).catch(() => {});
  };
  let moved = false;

  // A rejected move goes back to the model as a result, so it can pick again.
  const play = async (fn: (game: Game, now: number) => Game) => {
    try {
      await fx.move(fn);
      moved = true;
      return "Done. Your turn is over.";
    } catch (error) {
      if (error instanceof ActionRejected) {
        steps.push(`rejected(${error.data.reason})`);
        return `Not allowed: ${error.data.reason}`;
      }
      throw error;
    }
  };

  const readCard = toolDefinition({
    name: "read_card",
    description:
      "The question, its language, the choices to answer with (null means type the answer), the open entries to answer, and the entries answered so far with their answers",
  }).server(() => {
    step("read_card");
    return {
      question: round.prompt,
      language: languageNames[round.language],
      choices: round.choices,
      open: open.map((index) => ({ index, entry: label(round.tokens[index] as VisibleToken) })),
      answered: round.tokens.flatMap((t, index) =>
        t.outcome && t.answer !== null ? [{ index, entry: label(t), answer: t.answer }] : [],
      ),
    };
  });

  const checkScores = toolDefinition({
    name: "check_scores",
    description:
      "Your round points and total, the other players' too, who has banked, and how far the match has to go",
  }).server(() => {
    step("check_scores");
    const seated = standings(game);
    const you = seated.find((p) => p.id === me);
    return {
      you: { roundPoints: you?.points ?? 0, total: you?.total ?? 0 },
      others: seated
        .filter((p) => p.id !== me)
        .map((p) => ({ name: p.name, roundPoints: p.points, total: p.total, banked: p.out })),
      entriesLeft: open.length,
      card: `${game.roundNumber} of ${game.queue.length}`,
      scoreToWin: game.settings.targetScore || null,
    };
  });

  const index = z.literal(open).describe("The index of an open entry");

  const consider = toolDefinition({
    name: "consider",
    description: "Point at an entry you are thinking about, so the table sees it. Optional",
    inputSchema: z.object({ index }),
  }).server(async (input) => {
    step(`consider(${input.index})`);
    await fx.highlight(input.index);
    return "ok";
  });

  const given = round.choices
    ? z.enum(round.choices as [string, ...string[]]).describe("One of the card's choices")
    : z.string().trim().min(1).max(60).describe("In the card's language: see the typing rules");

  const answer = toolDefinition({
    name: "answer",
    description: "Your move: answer one open entry. Ends your turn",
    inputSchema: z.object({
      index,
      answer: given,
      confidence: z.int().min(0).max(100).describe("How sure you are, 0 to 100"),
    }),
  }).server((input) => {
    step(
      `answer(${input.index}, ${JSON.stringify(input.answer)}, ${input.confidence})`,
      input.confidence,
    );
    return play((g, now) => rules.answer(g, me, input.index, input.answer, now));
  });

  const bank = toolDefinition({
    name: "bank",
    description:
      "Your move: keep your round points and sit out the rest of this card. Ends your turn",
  }).server(() => {
    step("bank");
    return play((g, now) => rules.bank(g, me, now));
  });

  return {
    tools: [readCard, checkScores, consider, answer, bank],
    moved: () => moved,
    steps,
  };
}
