import { expect, test } from "bun:test";

import { chat, toolDefinition, type StreamChunk } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import * as z from "zod";

import { modelCalls } from "./trace.ts";

const readCard = toolDefinition({ name: "read_card", description: "" }).server(() => ({ q: 1 }));
const answer = toolDefinition({
  name: "answer",
  description: "",
  inputSchema: z.object({ index: z.number() }),
}).server(() => "Done");

async function run(responses: Parameters<ReturnType<typeof fakeText>["setResponses"]>[0]) {
  const adapter = fakeText();
  adapter.setResponses(responses);
  const chunks: StreamChunk[] = [];
  const started = Date.now();
  for await (const chunk of chat({
    adapter,
    threadId: "t",
    messages: [{ role: "user", content: "go" }],
    tools: [readCard, answer],
    agentLoopStrategy: ({ iterationCount }) => iterationCount < 2,
  })) {
    chunks.push(chunk);
  }
  return modelCalls(chunks, started);
}

test("splits a run into model calls with their reasoning, tools and results", async () => {
  const calls = await run([
    { thinking: "read first", toolCalls: [{ name: "read_card" }] },
    { thinking: "it's 2", text: "ok", toolCalls: [{ name: "answer", input: { index: 2 } }] },
  ]);
  expect(calls).toMatchObject([
    {
      reasoning: "read first",
      tools: [{ tool: "read_card", input: {}, result: { q: 1 } }],
      finish: "tool_calls",
    },
    {
      reasoning: "it's 2",
      text: "ok",
      tools: [{ tool: "answer", input: { index: 2 }, result: "Done" }],
    },
  ]);
  for (const call of calls) {
    expect(call.firstTokenMs).toBeGreaterThanOrEqual(0);
    expect(call.ms).toBeGreaterThanOrEqual(call.firstTokenMs ?? 0);
    expect(call.tokens).toBeGreaterThan(0);
  }
});

test("keeps a model call that failed", async () => {
  const calls = await run([{ toolCalls: [{ name: "read_card" }] }, { error: "boom" }]);
  expect(calls).toHaveLength(2);
  expect(calls[1]?.error).toBe("boom");
});
