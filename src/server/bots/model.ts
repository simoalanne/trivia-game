import { routeError } from "@better-rest/server";
import { openaiCompatibleText } from "@tanstack/ai-openai/compatible";

import { personaIds } from "../../shared/bots.ts";

export const BotsDisabled = routeError("BOTS_DISABLED", { status: 404 });

/** Bots play only where a model server is configured, so they can't run up a bill by accident. */
export function requireBots() {
  if (!process.env.BOT_BASE_URL) throw new BotsDisabled();
}

export const personasOffered = () => (process.env.BOT_BASE_URL ? personaIds : []);

// Chat Completions, not the Responses API: it's what local servers (llama.cpp, LM Studio, Ollama's
// /v1) speak, so moving from a local model to a hosted one is only a change of these variables.
// A local server with one model loaded ignores the model name and needs no key.
export const model = () =>
  openaiCompatibleText(process.env.BOT_MODEL || "default", {
    baseURL: process.env.BOT_BASE_URL ?? "",
    apiKey: process.env.BOT_API_KEY || "local",
  });
