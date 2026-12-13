import { routeError } from "@better-rest/server";

import { personaIds } from "../../shared/bots.ts";

export const BotsDisabled = routeError("BOTS_DISABLED", { status: 404 });

/** Bots play only where a model is configured, so they can't run up a bill by accident. */
export function requireBots() {
  if (!process.env.BOT_MODEL) throw new BotsDisabled();
}

export const personasOffered = () => (process.env.BOT_MODEL ? personaIds : []);
