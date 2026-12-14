import { createApp, onError, RouteError } from "@better-rest/server";
import type { HTMLBundle } from "bun";

import { requestLocale } from "../shared/locales.ts";
import { api, openApiDocument } from "./api.ts";
import llms from "./llms.txt" with { type: "text" };
import { log } from "./log.ts";
import { mcp } from "./mcp.ts";
import robots from "./robots.txt" with { type: "text" };
import { isOwner } from "./route.ts";

const logger = log("http");

const app = createApp(api, {
  interceptors: [
    onError((error, { request }) => {
      if (error instanceof RouteError && error.status < 500) return;
      const { pathname } = new URL(request.url);
      logger.error("{method} {path} failed: {error}", {
        method: request.method,
        path: pathname,
        error,
      });
    }),
  ],
  context: (request) => ({
    owner: isOwner(request.headers.get("authorization")),
    via: "api" as const,
  }),
  sse: { keepAlive: 5_000, initialComment: true },
});

const text = (body: string, type = "text/plain") =>
  new Response(body, {
    headers: { "content-type": `${type}; charset=utf-8`, "cache-control": "public, max-age=3600" },
  });

const preference = (request: Request, path = "") =>
  new Response(null, {
    status: 302,
    headers: {
      location: `/${requestLocale(
        request.headers.get("cookie") ?? undefined,
        request.headers.get("accept-language") ?? undefined,
      )}${path}`,
      vary: "accept-language, cookie",
    },
  });

function pageRoutes(page: HTMLBundle | Response) {
  return {
    "/robots.txt": text(robots),
    "/llms.txt": text(llms, "text/markdown"),
    "/": (request: Request) => preference(request),
    "/g/:code": (request: Bun.BunRequest<"/g/:code">) =>
      preference(request, `/g/${request.params.code}`),
    "/g/:code/watch": (request: Bun.BunRequest<"/g/:code/watch">) =>
      preference(request, `/g/${request.params.code}/watch`),
    "/:locale": page,
    "/:locale/g/:code": page,
    "/:locale/g/:code/watch": page,
  };
}

export function serve(
  page: HTMLBundle | Response,
  assets: Record<string, Response> = {},
  development = false,
) {
  return Bun.serve({
    ...app,
    routes: {
      ...app.routes,
      ...pageRoutes(page),
      ...assets,
      "/mcp": { POST: (request) => mcp.fetch(request) },
      "/api/openapi.json": Response.json(openApiDocument),
    },
    development: development && { hmr: false, console: true },
  });
}
