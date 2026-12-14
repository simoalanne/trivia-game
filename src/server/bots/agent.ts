import { chat, type StreamChunk } from "@tanstack/ai";

import { personas, type PersonaId } from "../../shared/bots.ts";
import * as rules from "../../shared/game/rules.ts";
import type { Player, Playing } from "../../shared/game/state.ts";
import { view, type VisibleToken } from "../../shared/game/view.ts";
import { highlight, publishActivity } from "../games/store.ts";
import { log } from "../log.ts";
import { model } from "./model.ts";
import { system, turn } from "./prompt.ts";
import { buildTools, type Effects } from "./tools.ts";
import { modelCalls } from "./trace.ts";

const logger = log("bots");

// A move any sooner lands before onlookers have seen the turn arrive.
const MIN_TURN_MS = 1200;
// A typical turn takes 2 to 4 model turns: read, maybe check scores or point, then move.
const MAX_MODEL_TURNS = 6;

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

  const threadId = `${code}:${game.roundNumber}:${bot.id}`;
  const systemPrompt = system(
    bot.name,
    persona.style,
    seen.round.choices ? null : seen.round.language,
  );
  const userPrompt = turn(game.roundNumber, game.queue.length, game.round.points[bot.id] ?? 0);
  // Streamed, so a run that fails partway still leaves what the model thought until then.
  const chunks: StreamChunk[] = [];
  let failure: unknown = null;
  try {
    for await (const chunk of chat({
      adapter: model(),
      threadId,
      systemPrompts: [systemPrompt],
      messages: [{ role: "user", content: userPrompt }],
      tools,
      toolChoice: "required",
      // Two moves in one reply then can't race: the second finds the turn gone.
      toolExecution: "sequential",
      modelOptions: { temperature: persona.temperature },
      agentLoopStrategy: ({ iterationCount }) => !moved() && iterationCount < MAX_MODEL_TURNS,
    })) {
      chunks.push(chunk);
      if (chunk.type === "RUN_ERROR") failure ??= chunk.message;
    }
  } catch (error) {
    failure = error;
  }

  const calls = modelCalls(chunks, started);
  const fallback = moved()
    ? null
    : failure !== null
      ? "model error"
      : calls.length >= MAX_MODEL_TURNS
        ? "out of model turns"
        : "stopped without a move";
  if (fallback) {
    steps.push(`fallback bank (${fallback})`);
    await paced((g, now) => rules.bank(g, bot.id, now)).catch((error: unknown) =>
      logger.error("Fallback bank failed for {bot} in {code}: {error}", {
        bot: bot.name,
        code,
        error,
      }),
    );
  }
  if (failure !== null) {
    logger.error("Bot {bot} in {code} failed: {error}", { bot: bot.name, code, error: failure });
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const tokens = calls.reduce((sum, call) => sum + (call.tokens ?? 0), 0);
  logger.info("{bot} {code} card {card}: {steps} {tokens} tok {seconds}s", {
    bot: bot.name,
    code,
    card: game.roundNumber,
    steps: steps.join(" → "),
    tokens,
    seconds,
  });
  logger.debug("Turn of {bot} in {code}", () => ({
    threadId,
    bot: bot.name,
    persona: bot.bot,
    model: process.env.BOT_MODEL || "default",
    card: game.roundNumber,
    outcome: fallback ? `fallback: ${fallback}` : "moved",
    seconds: Number(seconds),
    tokens,
    system: systemPrompt,
    prompt: userPrompt,
    calls,
  }));
}
