import { type InferServerRequest } from "@better-rest/server";
import * as z from "zod";

import { persona } from "../../shared/bots.ts";
import * as rules from "../../shared/game/rules.ts";
import { deck, settings } from "../../shared/game/settings.ts";
import { gameCode, playerName, type Game } from "../../shared/game/state.ts";
import { BotsDisabled, personasOffered, requireBots } from "../bots/model.ts";
import { log } from "../log.ts";
import { base } from "../route.ts";
import { countCards, dealFrom, deckOptions, pickCards } from "./deck.ts";
import {
  act,
  ActionRejected,
  create,
  GameNotFound,
  highlight,
  load,
  NotInGame,
  requirePlayer,
} from "./store.ts";
import { stream } from "./stream.ts";

const logger = log("games");

const PLAYER_COOKIE = "player";
const cookieOptions = { path: "/", httpOnly: true, sameSite: "lax", secure: true } as const;

function readPlayer(cookie: string | undefined) {
  const [code, id] = (new Bun.CookieMap(cookie ?? "").get(PLAYER_COOKIE) ?? "").split(".");
  return code && id ? { code, id } : null;
}

const playerCookie = (code: string, id: string) =>
  new Bun.Cookie(PLAYER_COOKIE, `${code}.${id}`, { ...cookieOptions, maxAge: 86_400 }).serialize();

const clearedPlayerCookie = new Bun.Cookie(PLAYER_COOKIE, "", {
  ...cookieOptions,
  maxAge: 0,
}).serialize();

async function seated(cookie: string | undefined) {
  const player = readPlayer(cookie);
  const row = player && (await load(player.code));
  return row && player && rules.isMember(row.state, player.id) ? { code: player.code } : null;
}

const visitor = base
  .meta({ access: "public" })
  .headers(z.object({ cookie: z.string().optional() }));

const game = base
  .meta({ access: "public" })
  .prefix("/games/:code")
  .params(z.object({ code: gameCode }))
  .headers(z.object({ cookie: z.string().optional() }))
  .error(GameNotFound)
  .error(NotInGame)
  .error(ActionRejected)
  .use(async ({ params, headers, next }) => {
    const player = readPlayer(headers.cookie);
    if (player?.code !== params.code) {
      throw (await load(params.code)) ? new NotInGame() : new GameNotFound();
    }
    return next({ context: { player: player.id } });
  });

type Input = Pick<InferServerRequest<typeof game>, "params" | "context">;

// TODO: Actions return only the committed version, so a player sees the result of their own
// action only after the stream delivers it (save, publish, reload, SSE). Optimistic updates hide
// this for ready, settings and the deck, but answer, bank and start wait for the full trip.
// Consider returning `{ game: view(state), version }` here and writing it to the cache in
// `onSuccess`, leaving the stream for other players' changes.

const play = ({ params, context }: Input, fn: (g: Game, me: string, now: number) => Game) =>
  act(params.code, (g, now) => fn(g, requirePlayer(g, context.player), now));

export const gameRoutes = {
  session: visitor
    .get("/session")
    .openAPI({ summary: "The game this browser is seated in, or null" })
    .handler(async ({ headers, respond }) => {
      const seat = await seated(headers.cookie);
      const stale = !seat && readPlayer(headers.cookie);
      return respond(seat, stale ? { cookies: [clearedPlayerCookie] } : {});
    }),
  create: visitor
    .post("/games")
    .body(z.object({ name: playerName }))
    .openAPI({ summary: "Host a new game, or get the one this browser is already seated in" })
    .handler(async ({ headers, body, respond }) => {
      const seat = await seated(headers.cookie);
      if (seat) return respond(seat);
      const { code, playerId } = await create(body.name);
      return respond({ code }, { cookies: [playerCookie(code, playerId)] });
    }),
  join: visitor
    .post("/games/:code/join")
    .params(z.object({ code: gameCode }))
    .body(z.object({ name: playerName }))
    .error(GameNotFound)
    .error(ActionRejected)
    .openAPI({ summary: "Take a seat in a game, unless this browser is seated in one already" })
    .handler(async ({ headers, params, body, respond }) => {
      const seat = await seated(headers.cookie);
      if (seat) return respond(seat);
      const id = crypto.randomUUID();
      await act(params.code, (g) => rules.join(g, id, body.name));
      return respond({ code: params.code }, { cookies: [playerCookie(params.code, id)] });
    }),
  options: base
    .meta({ access: "public" })
    .get("/deck-options")
    .openAPI({ summary: "What the cards can be filtered by, and the collections" })
    .handler(() => deckOptions()),
  watch: base
    .meta({ access: "public" })
    .get("/games/:code/watch")
    .params(z.object({ code: gameCode }))
    .error(GameNotFound)
    .openAPI({
      summary:
        "Stream a game as an onlooker sees it, without a seat: the same view players get, a snapshot now and after every change. Needs no cookie and allows no actions",
    })
    .handler(({ params, signal }) => stream(params.code, null, signal)),
  leave: game.post("/leave").handler(async ({ params, context, respond }) => {
    await act(params.code, (g, now) => rules.leave(g, context.player, now)).catch(
      (error: unknown) =>
        logger.warning("Leaving {code} failed: {error}", { code: params.code, error }),
    );
    return respond(null, { cookies: [clearedPlayerCookie] });
  }),
  events: game
    .get("/events")
    .openAPI({
      summary: "Stream the game as players see it: a snapshot now and after every change",
    })
    .handler(({ params, context, signal }) => stream(params.code, context.player, signal)),
  highlight: game
    .post("/highlight")
    .body(z.object({ index: z.int().nullable() }))
    .openAPI({
      summary:
        "Show the other players which entry you're looking at, or none. Not saved, and ignored unless it's your turn",
    })
    .handler(({ params, context, body }) => highlight(params.code, context.player, body.index)),
  ready: game
    .post("/ready")
    .body(z.object({ ready: z.boolean() }))
    .handler((input) => play(input, (g, me) => rules.setReady(g, me, input.body.ready))),
  settings: game
    .post("/settings")
    .body(settings.partial())
    .handler((input) => play(input, (g, me) => rules.setSettings(g, me, input.body))),
  deck: game
    .post("/deck")
    .body(deck)
    .handler(({ params, context, body }) =>
      act(params.code, async (g) =>
        rules.setDeck(g, requirePlayer(g, context.player), body, await countCards(body)),
      ),
    ),
  start: game
    .post("/start")
    .handler(({ params, context }) =>
      act(params.code, async (g, now) =>
        rules.start(
          g,
          requirePlayer(g, context.player),
          await dealFrom(await pickCards(g.deck), 0),
          now,
        ),
      ),
    ),
  answer: game
    .post("/answer")
    .body(z.object({ index: z.int(), answer: z.string().trim().min(1).max(60) }))
    .handler((input) =>
      play(input, (g, me, now) => rules.answer(g, me, input.body.index, input.body.answer, now)),
    ),
  bots: base
    .meta({ access: "public" })
    .get("/bots")
    .openAPI({
      summary: "The bot personas a host can seat, or none when this server has no model for them",
    })
    .handler(() => personasOffered()),
  addBot: game
    .post("/bots")
    .body(z.object({ persona }))
    .error(BotsDisabled)
    .openAPI({ summary: "Host only, in the lobby: seat a bot with the given persona" })
    .handler((input) =>
      play(input, (g, me) => {
        requireBots();
        return rules.addBot(g, me, crypto.randomUUID(), input.body.persona);
      }),
    ),
  replace: game
    .post("/replace")
    .body(z.object({ player: z.string(), persona }))
    .error(BotsDisabled)
    .openAPI({
      summary:
        "Host only, between cards: hand a person's seat, the host's own included, to a bot that keeps their score. A host who hands over their own seat stays host, watching",
    })
    .handler((input) =>
      play(input, (g, me) => {
        requireBots();
        return rules.replaceWithBot(
          g,
          me,
          input.body.player,
          crypto.randomUUID(),
          input.body.persona,
        );
      }),
    ),
  watching: game
    .post("/watching")
    .body(z.object({ watching: z.boolean() }))
    .openAPI({
      summary:
        "Host only, in the lobby: get up from your seat to watch, staying host, or sit back down under the same name. A host can start a game they only watch",
    })
    .handler((input) => play(input, (g, me) => rules.setWatching(g, me, input.body.watching))),
  kick: game
    .post("/kick")
    .body(z.object({ player: z.string() }))
    .openAPI({
      summary:
        "Host only: remove another player, as if they had left; their turn passes on. They can join again with the code. Kicking yourself or someone not in the game changes nothing",
    })
    .handler((input) => play(input, (g, me, now) => rules.kick(g, me, input.body.player, now))),
  bank: game.post("/bank").handler((input) => play(input, (g, me, now) => rules.bank(g, me, now))),
};
