import { createToolsFromRoutes } from "@better-rest/server";
import { createMcpHandler, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";

import { cardRoutes, collectionRoutes } from "./cards/routes.ts";
import { isOwner } from "./route.ts";
import { commonsRoutes, wikidataRoutes } from "./wikimedia/routes.ts";

const tools = createToolsFromRoutes({
  cards: cardRoutes,
  collections: collectionRoutes,
  commons: commonsRoutes,
  wikidata: wikidataRoutes,
});

export const mcp = createMcpHandler(({ requestInfo }) => {
  const owner = isOwner(requestInfo?.headers.get("authorization"));
  // Tools only change on deploy. Advertising listChanged makes clients hold a stream open, which
  // keeps a Vercel function alive and billed for as long as they are connected.
  const server = new McpServer(
    { name: "trivia", version: "1.0.0" },
    { capabilities: { tools: { listChanged: false } } },
  );
  for (const { definition, call } of tools) {
    const { name, inputSchema, outputSchema, ...config } = definition;
    server.registerTool(
      name,
      {
        ...config,
        inputSchema: fromJsonSchema<Record<string, unknown>>(inputSchema),
        ...(outputSchema && { outputSchema: fromJsonSchema(outputSchema) }),
      },
      (args, { mcpReq }) => call(args, { context: { owner, via: "mcp" }, signal: mcpReq.signal }),
    );
  }
  return server;
});
