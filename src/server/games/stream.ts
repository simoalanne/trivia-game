import { sseEvent } from "@better-rest/server";

import { expire, isMember, nextDeadline, nextRound, wantsCard } from "../../shared/game/rules.ts";
import { MAX_PLAYERS, type Game } from "../../shared/game/state.ts";
import { view } from "../../shared/game/view.ts";
import { playBotTurn } from "../bots/runner.ts";
import { log } from "../log.ts";
import { dealFrom } from "./deck.ts";
import { act, GameNotFound, load, requirePlayer, subscribe, type Message } from "./store.ts";

// Vercel stops a function at 300 seconds. Ending first lets the browser reconnect cleanly, and
// bounds how long a closed tab's stream lingers, since Bun on Vercel never hears it close.
const LIFETIME_MS = 270_000;

const tick = (code: string) =>
  act(code, async (g, now) =>
    wantsCard(g, now) ? nextRound(g, await dealFrom(g.queue, g.roundNumber), now) : expire(g, now),
  );

/**
 * The game as `me` sees it, or as an onlooker does when `me` is null: a snapshot now and after
 * every change, plus highlights. Throws before streaming if the game is gone or `me` isn't in it.
 */
export async function stream(code: string, me: string | null, signal: AbortSignal) {
  const inbox: (Message | null)[] = [];
  let wake = () => {};
  // Subscribed before the first read, so no change can slip in between.
  const unsubscribe = await subscribe(code, (message) => {
    inbox.push(message);
    wake();
  });
  let first;
  try {
    first = await load(code);
    if (!first) throw new GameNotFound();
    if (me !== null) requirePlayer(first.state, me);
  } catch (error) {
    unsubscribe();
    throw error;
  }

  const ends = AbortSignal.any([signal, AbortSignal.timeout(LIFETIME_MS)]);
  ends.addEventListener("abort", () => wake(), { once: true });

  const snapshot = (state: Game | null, version: number) =>
    state && (me === null || isMember(state, me))
      ? sseEvent({ game: view(state), me, now: Date.now(), version }, { id: String(version) })
      : null;
  const gone = () =>
    sseEvent({ game: null, me, now: Date.now(), version: Number.MAX_SAFE_INTEGER });

  return (async function* () {
    try {
      let { state, version } = first;
      let tried = 0;
      playBotTurn(code, state);
      yield snapshot(state, version) ?? gone();
      while (!ends.aborted) {
        const message = inbox.shift();
        if (message === undefined) {
          // Every stream applies a passed deadline, one seat after another, so usually the first
          // does and the rest see its change arrive first. A server whose clock is behind changes
          // nothing, so try again a second later. Onlookers go after every seat, but they still go:
          // they may be all that keeps a game moving.
          const deadline = nextDeadline(state);
          const seat = state.players.find((p) => p.id === me)?.seat ?? MAX_PLAYERS;
          const due = deadline === null ? null : Math.max(deadline + 50 + seat * 300, tried + 1000);
          let timer: ReturnType<typeof setTimeout> | undefined;
          await new Promise<void>((resolve) => {
            wake = resolve;
            if (due !== null) timer = setTimeout(resolve, Math.max(0, due - Date.now()));
          });
          clearTimeout(timer);
          if (due !== null && !inbox.length && !ends.aborted && Date.now() >= due) {
            tried = Date.now();
            // Another stream may tick the game instead, so a failure here is only worth a warning.
            await tick(code).catch((error: unknown) =>
              log("games").warning("Tick of {code} failed: {error}", { code, error }),
            );
          }
          continue;
        }
        if (message && "highlight" in message) {
          yield sseEvent({ highlight: message.highlight });
          continue;
        }
        if (message && "activity" in message) {
          yield sseEvent({ activity: message.activity });
          continue;
        }
        const next = message ?? (await load(code)) ?? { state: null, version: version + 1 };
        if (next.version <= version) continue;
        version = next.version;
        const event = snapshot(next.state, version);
        if (!event || !next.state) {
          yield gone();
          return;
        }
        state = next.state;
        playBotTurn(code, state);
        yield event;
      }
    } finally {
      unsubscribe();
    }
  })();
}
