import { toolDefinition } from "@tanstack/ai";
import * as z from "zod";

import * as rules from "../../shared/game/rules.ts";
import type { Game, Playing } from "../../shared/game/state.ts";
import { standings, type VisibleToken } from "../../shared/game/view.ts";
import { ActionRejected } from "../games/store.ts";

export type Effects = {
  /** Applies the bot's move, unless the turn has moved on. */
  move: (fn: (game: Game, now: number) => Game) => Promise<unknown>;
  /** Shows the table which tool the bot is using. */
  activity: (step: string, confidence?: number) => Promise<unknown>;
};

/**
 * The tools for one bot turn. They see only what every player sees (`GameView`'s tokens), never
 * the game itself, so no tool can hand the model an answer that isn't revealed yet. The card
 * itself comes in the turn's prompt.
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

  const checkScores = toolDefinition({
    name: "check_scores",
    description:
      "Your round points and total, the other players' too, who has banked, and the score to win",
  }).server(() => {
    step("check_scores");
    const seated = standings(game);
    const you = seated.find((p) => p.id === me);
    return {
      you: { roundPoints: you?.points ?? 0, total: you?.total ?? 0 },
      others: seated
        .filter((p) => p.id !== me)
        .map((p) => ({ name: p.name, roundPoints: p.points, total: p.total, banked: p.out })),
      scoreToWin: game.settings.targetScore || null,
    };
  });

  const index = z.literal(open).describe("The index of an open entry");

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
    tools: [checkScores, answer, bank],
    moved: () => moved,
    steps,
  };
}
