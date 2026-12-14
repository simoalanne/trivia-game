import { useMutation } from "@tanstack/react-query";

import type { PersonaId } from "../../../shared/bots.ts";
import { Rejected } from "../../../shared/game/rejections.ts";
import { setDeck, setReady, setSettings } from "../../../shared/game/rules.ts";
import type { Deck, Settings } from "../../../shared/game/settings.ts";
import type { GameView } from "../../../shared/game/view.ts";
import { client, queries } from "../../api.ts";
import { useLocale } from "../../messages.ts";
import type { GameSync } from "./use-game-sync.ts";

export function useGameActions(
  code: string,
  { me, offset, addPatch, settle, highlight }: GameSync,
  onError: (error: unknown) => void,
) {
  const locale = useLocale();
  const params = { code };

  const patch = (apply: (game: GameView) => GameView) =>
    addPatch((game) => {
      try {
        return apply(game);
      } catch (error) {
        if (error instanceof Rejected) return game;
        throw error;
      }
    });

  const optimistic = <B>(move: (body: B, now: number) => (game: GameView) => GameView) => ({
    onMutate: ({ body }: { body: B }) => patch(move(body, Date.now() + offset)),
    onSuccess: ({ body }: { body: { version: number } }, _: unknown, id: number | undefined) =>
      id !== undefined && settle(id, body.version),
    onError: (error: unknown, _: unknown, id: number | undefined) => {
      if (id !== undefined) settle(id);
      onError(error);
    },
  });

  const ready = useMutation({
    ...queries.games.ready.mutationOptions(),
    ...optimistic((body: { ready: boolean }) => (g) => setReady(g, me, body.ready)),
  });
  const settings = useMutation({
    ...queries.games.settings.mutationOptions(),
    ...optimistic((body: Partial<Settings>) => (g) => setSettings(g, me, body)),
  });
  const deck = useMutation({
    ...queries.games.deck.mutationOptions(),
    ...optimistic(
      (body: Deck) => (g) => setDeck(g, me, body, g.phase === "lobby" ? g.matching : 0),
    ),
  });
  const leave = useMutation(
    queries.games.leave.mutationOptions({ onSettled: () => location.assign(`/${locale}`) }),
  );
  const start = useMutation(queries.games.start.mutationOptions({ onError }));
  const answer = useMutation(queries.games.answer.mutationOptions({ onError }));
  const bank = useMutation(queries.games.bank.mutationOptions({ onError }));
  const kick = useMutation(queries.games.kick.mutationOptions({ onError }));
  const addBot = useMutation(queries.games.addBot.mutationOptions({ onError }));
  const replace = useMutation(queries.games.replace.mutationOptions({ onError }));
  const watching = useMutation(queries.games.watching.mutationOptions({ onError }));

  // Losing a highlight is harmless: the next one or the next change replaces it.
  const open = (index: number | null) => {
    highlight(index);
    void client.games.highlight({ params, body: { index } }).catch(() => {});
  };

  return {
    setReady: (body: boolean) => ready.mutate({ params, body: { ready: body } }),
    changeSettings: (body: Partial<Settings>) => settings.mutate({ params, body }),
    changeDeck: (body: Deck) => deck.mutate({ params, body }),
    open,
    start: () => start.mutate({ params }),
    answer: (index: number, given: string) =>
      answer.mutate({ params, body: { index, answer: given } }),
    bank: () => bank.mutate({ params }),
    kick: (player: string) => kick.mutate({ params, body: { player } }),
    addBot: (persona: PersonaId) => addBot.mutate({ params, body: { persona } }),
    replace: (player: string, persona: PersonaId) =>
      replace.mutate({ params, body: { player, persona } }),
    setWatching: (body: boolean) => watching.mutate({ params, body: { watching: body } }),
    leave: () => leave.mutate({ params }),
    starting: start.isPending,
    banking: bank.isPending,
    leaving: leave.isPending,
  };
}

export type GameActions = ReturnType<typeof useGameActions>;
