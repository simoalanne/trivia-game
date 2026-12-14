import { routeError } from "@better-rest/server";
import { openaiCompatibleText } from "@tanstack/ai-openai/compatible";

import { personaIds } from "../../shared/bots.ts";

export const BotsDisabled = routeError("BOTS_DISABLED", { status: 404 });

/** Bots play only where a model server is configured, so they can't run up a bill by accident. */
export function requireBots() {
  if (!process.env.BOT_BASE_URL) throw new BotsDisabled();
}

export const personasOffered = () => (process.env.BOT_BASE_URL ? personaIds : []);

type InputItem = { type?: string; summary?: { text: string }[]; content?: unknown };

// A model's reasoning goes back to it as a reasoning item holding only a summary. llama.cpp
// rejects a reasoning item without a content array ("item['content'] is not an array"), so the
// second model call of every turn that uses a tool failed there; OpenAI takes either.
const withReasoningContent = async (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof init?.body !== "string") return fetch(input, init);
  const body = JSON.parse(init.body) as { input?: InputItem[] };
  for (const item of body.input ?? []) {
    if (item.type !== "reasoning" || Array.isArray(item.content)) continue;
    item.content = (item.summary ?? []).map(({ text }) => ({ type: "reasoning_text", text }));
  }
  return fetch(input, { ...init, body: JSON.stringify(body) });
};

// The Responses API: OpenAI's reasoning models take tools only there, and llama.cpp speaks it too.
// A local server with one model loaded ignores the model name and needs no key.
export const model = () =>
  openaiCompatibleText(process.env.BOT_MODEL || "default", {
    baseURL: process.env.BOT_BASE_URL ?? "",
    apiKey: process.env.BOT_API_KEY || "local",
    api: "responses",
    fetch: withReasoningContent,
  });
