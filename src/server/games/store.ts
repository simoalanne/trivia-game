import { routeError } from "@better-rest/server";
import { RedisClient } from "bun";
import * as z from "zod";

import { Rejected, rejections } from "../../shared/game/rejections.ts";
import { createGame, isMember } from "../../shared/game/rules.ts";
import { anyCard } from "../../shared/game/settings.ts";
import type { Game } from "../../shared/game/state.ts";
import { log } from "../log.ts";
import { countCards } from "./deck.ts";

const logger = log("store");

export const GameNotFound = routeError("GAME_NOT_FOUND", { status: 404 });
export const NotInGame = routeError("NOT_IN_GAME", { status: 403 });
export const ActionRejected = routeError("ACTION_REJECTED", {
  status: 409,
  data: z.object({ reason: z.enum(rejections) }),
});

const CHANNEL = "games";
// Nothing else ends an abandoned game: it's deleted this long after its last change.
const TTL_SECONDS = 600;

const redis = new RedisClient(process.env.REDIS_URL);

const gameKey = (code: string) => `game:${code}`;

/** What a bot is doing on its turn: thinking, or the tool it calls, with its confidence in an answer. */
export type Activity = { player: string; step: string; confidence?: number };

/** What a game's channel carries: its new state (null once deleted), or news that isn't saved. */
export type Message =
  | { code: string; version: number; state: Game | null }
  | { code: string; highlight: { player: string; index: number | null } }
  | { code: string; activity: Activity };

// Runs atomically inside Redis: writes only if the version is still the one read, so concurrent
// actions can't overwrite each other. Expected version -1 means the game must not exist yet. The
// message carries the state, so nobody listening has to read it back.
const SAVE = `
local current = redis.call('HGET', KEYS[1], 'version') or '-1'
if current ~= ARGV[1] then return 0 end
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1])
else
  redis.call('HSET', KEYS[1], 'state', ARGV[2], 'version', ARGV[1] + 1)
  redis.call('EXPIRE', KEYS[1], ARGV[3])
end
redis.call('PUBLISH', ARGV[4], ARGV[5])
return 1`;

async function save(code: string, expected: number, next: Game | null) {
  const message: Message = { code, version: expected + 1, state: next };
  const saved = await redis.send("EVAL", [
    SAVE,
    "1",
    gameKey(code),
    String(expected),
    next ? JSON.stringify(next) : "",
    String(TTL_SECONDS),
    CHANNEL,
    JSON.stringify(message),
  ]);
  return saved === 1;
}

const newCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    (n) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n % 32],
  ).join("");

export async function create(hostName: string) {
  const matching = await countCards(anyCard);
  const host = { id: crypto.randomUUID(), name: hostName };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const game = createGame(newCode(), host, matching);
    if (await save(game.code, -1, game)) return { code: game.code, playerId: host.id };
    logger.warning("Game code {code} was taken, trying another", { code: game.code });
  }
  throw new Error("Could not find a free game code");
}

export async function load(code: string) {
  const row = await redis.hgetall(gameKey(code));
  if (!row.state) return null;
  return { state: JSON.parse(row.state) as Game, version: Number(row.version) };
}

/**
 * Runs `fn` on the current game and saves the state it returns; null deletes the
 * game. If the game changed meanwhile, runs `fn` again on the new state. A change
 * reaches every stream of the game. Returns the version that includes the change.
 */
export async function act(
  code: string,
  fn: (game: Game, now: number) => Game | null | Promise<Game | null>,
) {
  try {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const row = await load(code);
      if (!row) throw new GameNotFound();
      const next = await fn(row.state, Date.now());
      if (JSON.stringify(next) === JSON.stringify(row.state)) return { version: row.version };
      if (await save(code, row.version, next)) {
        // A few retries are normal when players move at once; more means something keeps writing.
        if (attempt >= 3)
          logger.warning("{code} took {attempts} tries to save", { code, attempts: attempt + 1 });
        return { version: row.version + 1 };
      }
      logger.debug("{code} changed during an action, retrying", { code, attempt });
    }
    throw new Error(`Game ${code} kept changing during an action`);
  } catch (error) {
    if (error instanceof Rejected) throw new ActionRejected({ data: { reason: error.reason } });
    throw error;
  }
}

/** Tells everyone watching which entry a player is looking at, without saving it. */
export async function highlight(code: string, player: string, index: number | null) {
  const message: Message = { code, highlight: { player, index } };
  await redis.publish(CHANNEL, JSON.stringify(message));
}

/** Tells everyone watching what a bot is doing, without saving it. */
export async function publishActivity(code: string, activity: Activity) {
  const message: Message = { code, activity };
  await redis.publish(CHANNEL, JSON.stringify(message));
}

export function requirePlayer(game: Game, playerId: string) {
  if (!isMember(game, playerId)) throw new NotInGame();
  return playerId;
}

/** True for the first caller with this key, so a bot's turn is played once however many streams see it. */
export async function claim(key: string) {
  return (await redis.send("SET", [key, "1", "NX", "EX", String(TTL_SECONDS)])) === "OK";
}

/** Null asks a listener to read the game again, because messages may have been lost. */
type Listener = (message: Message | null) => void;

const listeners = new Map<string, Set<Listener>>();
// A subscribed client can't run other commands, so pub/sub gets its own connection.
let subscriber: Promise<RedisClient> | null = null;

const resyncAll = () => {
  for (const set of listeners.values()) for (const listener of set) listener(null);
};

function listen() {
  subscriber ??= (async () => {
    const client = await redis.duplicate();
    const deliver = (raw: string) => {
      const message = JSON.parse(raw) as Message;
      for (const listener of listeners.get(message.code) ?? []) listener(message);
    };
    let subscribed = false;
    // Bun reconnects on its own but doesn't renew the subscription, and changes published while
    // it was down are lost: subscribe again (dropping the old listener so it isn't called twice)
    // and have every stream read its game again.
    client.onconnect = () => {
      if (!subscribed) return;
      void client
        .unsubscribe(CHANNEL)
        .then(() => client.subscribe(CHANNEL, deliver))
        .then(() => logger.info("Redis reconnected, subscribed again"))
        .catch((error: unknown) =>
          logger.error("Subscribing again after a reconnect failed: {error}", { error }),
        )
        .finally(resyncAll);
    };
    client.onclose = (error) => {
      logger.warning("Redis subscription closed: {error}", { error });
      subscriber = null;
      resyncAll();
      if (listeners.size) {
        void listen().catch((error: unknown) =>
          logger.error("Listening again after the subscription closed failed: {error}", { error }),
        );
      }
    };
    await client.subscribe(CHANNEL, deliver);
    subscribed = true;
    return client;
  })().catch((error: unknown) => {
    subscriber = null;
    throw error;
  });
  return subscriber;
}

/** Calls `listener` with every message about the game, published by any server instance. */
export async function subscribe(code: string, listener: Listener) {
  await listen();
  const set = listeners.get(code) ?? new Set();
  set.add(listener);
  listeners.set(code, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(code);
  };
}
