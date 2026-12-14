import type { StreamChunk } from "@tanstack/ai";

type ToolCall = { tool: string; input?: unknown; result?: unknown };

/** One request to the model and the tools it asked for in reply. */
export type ModelCall = {
  ms: number;
  /** Until the first token: waiting for the server and reading the prompt, before generating. */
  firstTokenMs?: number;
  reasoning?: string;
  text?: string;
  tools: ToolCall[];
  tokens?: number;
  /** As the server reported it, with cached input tokens where it counts them. */
  usage?: unknown;
  finish?: string;
  error?: string;
};

const parse = (content: unknown) => {
  if (typeof content !== "string") return content;
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return content;
  }
};

/**
 * Splits a chat run into its model calls. Each call ends at its RUN_FINISHED, and
 * the next starts once the last of its tool results is back, so `ms` is the model's own time.
 */
export function modelCalls(chunks: StreamChunk[], started: number): ModelCall[] {
  const calls: ModelCall[] = [];
  const byId = new Map<string, ToolCall>();
  let from = started;
  let last = started;
  let current: ModelCall = { ms: 0, tools: [] };
  for (const chunk of chunks as (StreamChunk & Record<string, unknown>)[]) {
    const at = typeof chunk.timestamp === "number" ? chunk.timestamp : last;
    last = at;
    if (
      current.firstTokenMs === undefined &&
      ["REASONING_MESSAGE_CONTENT", "TEXT_MESSAGE_CONTENT", "TOOL_CALL_START"].includes(chunk.type)
    ) {
      current.firstTokenMs = at - from;
    }
    switch (chunk.type) {
      case "REASONING_MESSAGE_CONTENT":
        current.reasoning = (current.reasoning ?? "") + String(chunk.delta);
        break;
      case "TEXT_MESSAGE_CONTENT":
        current.text = (current.text ?? "") + String(chunk.delta);
        break;
      case "TOOL_CALL_START": {
        const call: ToolCall = { tool: String(chunk.toolCallName) };
        byId.set(String(chunk.toolCallId), call);
        current.tools.push(call);
        break;
      }
      case "TOOL_CALL_END": {
        const call = byId.get(String(chunk.toolCallId));
        if (call) call.input = chunk.input;
        break;
      }
      case "TOOL_CALL_RESULT": {
        const call = byId.get(String(chunk.toolCallId));
        if (call) call.result = parse(chunk.content);
        from = at;
        break;
      }
      case "RUN_FINISHED": {
        const usage = chunk.usage as { totalTokens?: number } | undefined;
        const meta = chunk.metadata as { tanstack?: { finishReason?: string } } | undefined;
        const finish = chunk.finishReason ?? meta?.tanstack?.finishReason;
        // The whole chat ends with a RUN_FINISHED of its own, after the last model call's.
        if (!usage && !current.reasoning && !current.text && !current.tools.length) break;
        current.ms = at - from;
        if (usage?.totalTokens !== undefined) current.tokens = usage.totalTokens;
        if (usage) current.usage = usage;
        if (typeof finish === "string") current.finish = finish;
        calls.push(current);
        current = { ms: 0, tools: [] };
        from = at;
        break;
      }
      case "RUN_ERROR":
        current.error = String(chunk.message);
        break;
    }
  }
  // A call cut short by an error has no RUN_FINISHED.
  if (current.reasoning || current.text || current.tools.length || current.error) {
    calls.push({ ...current, ms: last - from });
  }
  return calls;
}
