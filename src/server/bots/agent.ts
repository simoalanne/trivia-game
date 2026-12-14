import { chat, type StreamChunk } from "@tanstack/ai";

import { personas, type PersonaId } from "../../shared/bots.ts";
import * as rules from "../../shared/game/rules.ts";
import type { Player, Playing } from "../../shared/game/state.ts";
import { view, type VisibleToken } from "../../shared/game/view.ts";
import { highlight, publishActivity } from "../games/store.ts";
import { model } from "./model.ts";
import { system, turn } from "./prompt.ts";
import { buildTools, type Effects } from "./tools.ts";

// A move any sooner lands before onlookers have seen the turn arrive.
const MIN_TURN_MS = 1200;
// A typical turn takes 2 to 4 model turns: read, maybe check scores or point, then move.
const MAX_MODEL_TURNS = 6;

const tokensUsed = (chunks: StreamChunk[]) => {
  const usage = chunks.findLast((c) => c.type === "RUN_FINISHED" && "usage" in c && c.usage);
  const found = usage && "usage" in usage ? usage.usage : null;
  return found && "totalTokens" in found ? `${found.totalTokens} tok` : "";
};

/**
 * Plays one bot turn with the model. Whatever goes wrong (no reply, no move, a rejected move),
 * the bot banks, so the game never waits on a bot.
 */
export async function playTurn(
  code: string,
  game: Playing,
  bot: Player & { bot: PersonaId },
  move: Effects["move"],
) {
  const persona = personas[bot.bot];
  const seen = view(game) as Playing<VisibleToken>;
  const started = Date.now();
  const paced: Effects["move"] = async (fn) => {
    await Bun.sleep(Math.max(0, started + MIN_TURN_MS - Date.now()));
    return move(fn);
  };
  const { tools, moved, steps } = buildTools(seen, bot.id, {
    move: paced,
    highlight: (index) => highlight(code, bot.id, index),
    activity: (step, confidence) =>
      publishActivity(code, {
        player: bot.id,
        step,
        ...(confidence !== undefined && { confidence }),
      }),
  });
  void publishActivity(code, { player: bot.id, step: "thinking" }).catch(() => {});

  let used = "";
  try {
    const result = await chat({
      adapter: model(),
      threadId: `${code}:${game.roundNumber}:${bot.id}`,
      systemPrompts: [
        system(bot.name, persona.style, seen.round.choices ? null : seen.round.language),
      ],
      messages: [
        {
          role: "user",
          content: turn(game.roundNumber, game.queue.length, game.round.points[bot.id] ?? 0),
        },
      ],
      tools,
      toolChoice: "required",
      // Two moves in one reply then can't race: the second finds the turn gone.
      toolExecution: "sequential",
      modelOptions: { temperature: persona.temperature },
      agentLoopStrategy: ({ iterationCount }) => !moved() && iterationCount < MAX_MODEL_TURNS,
      stream: false,
    });
    used = tokensUsed(result.chunks);
  } catch (error) {
    console.error(`bot ${bot.name} in ${code}`, error);
  } finally {
    if (!moved()) {
      steps.push("fallback bank");
      await paced((g, now) => rules.bank(g, bot.id, now)).catch(() => {});
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.info(
      `bot ${bot.name} ${code} card ${game.roundNumber}: ${steps.join(" → ")} ${used} ${seconds}s`,
    );
  }
}
