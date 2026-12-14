import { isDefinedError } from "@better-rest/core";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";

import type { GameView } from "../../../shared/game/view.ts";
import { client } from "../../api.ts";
import { useLocale } from "../../messages.ts";

type Snapshot = { game: GameView | null; me: string | null; now: number; version: number };
type Patch = { id: number; apply: (game: GameView) => GameView; until: number };
type Highlight = { player: string; index: number | null };
export type Activity = { player: string; step: string; confidence?: number };

let patchIds = 0;

type StreamHandlers = {
  onSnapshot: (snapshot: Snapshot) => void;
  onHighlight: (highlight: Highlight) => void;
  onActivity: (activity: Activity) => void;
  onNotSeated: () => void;
  onNotFound: () => void;
  onFailure: () => void;
};

function useStream(code: string, watching: boolean, handlers: StreamHandlers) {
  const receive = useEffectEvent((snapshot: Snapshot) => handlers.onSnapshot(snapshot));
  const highlighted = useEffectEvent((highlight: Highlight) => handlers.onHighlight(highlight));
  const acted = useEffectEvent((activity: Activity) => handlers.onActivity(activity));
  const notSeated = useEffectEvent(() => handlers.onNotSeated());
  const notFound = useEffectEvent(() => handlers.onNotFound());
  const failed = useEffectEvent(() => handlers.onFailure());
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      while (!controller.signal.aborted) {
        try {
          const { body } = await (watching ? client.games.watch : client.games.events)({
            params: { code },
            fetchOptions: { signal: controller.signal },
          });
          for await (const { data } of body) {
            if ("highlight" in data) {
              highlighted(data.highlight);
              continue;
            }
            if ("activity" in data) {
              acted(data.activity);
              continue;
            }
            receive(data);
            if (!data.game) return;
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          if (isDefinedError(error, client.games.events) && error.code === "NOT_IN_GAME") {
            notSeated();
            return;
          }
          if (
            (isDefinedError(error, client.games.events) ||
              isDefinedError(error, client.games.watch)) &&
            error.code === "GAME_NOT_FOUND"
          ) {
            notFound();
            return;
          }
          failed();
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    })();
    return () => controller.abort();
  }, [code, watching]);
}

type SyncHandlers = {
  onChange: (before: GameView | null, after: GameView | null, me: string) => void;
  onNotSeated: () => void;
};

export function useGameSync(
  code: string,
  watching: boolean,
  { onChange, onNotSeated }: SyncHandlers,
) {
  const locale = useLocale();
  const queryClient = useQueryClient();
  const key = ["game", code];
  const server =
    useQuery<Snapshot>({ queryKey: key, queryFn: skipToken, staleTime: Infinity }).data ?? null;
  const [patches, setPatches] = useState<Patch[]>([]);
  const [unreachable, setUnreachable] = useState(false);
  const [offset, setOffset] = useState(0);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  // Each bot's latest step, kept after its turn so its confidence stays on show until it plays again.
  const [activities, setActivities] = useState<Record<string, Activity>>({});

  useStream(code, watching, {
    onSnapshot: (next) => {
      setUnreachable(false);
      onChange(server?.game ?? null, next.game, next.me ?? "");
      setOffset(next.now - Date.now());
      // A highlight lasts until the game changes: an answer, a bank or a timeout ends it.
      if (next.version !== server?.version) setHighlight(null);
      queryClient.setQueryData(key, next);
      setPatches((current) => current.filter((patch) => patch.until > next.version));
      if (!next.game) location.assign(`/${locale}`);
    },
    onHighlight: setHighlight,
    onActivity: (activity) =>
      setActivities((current) => ({ ...current, [activity.player]: activity })),
    onNotSeated,
    onNotFound: () => location.replace(`/${locale}?error=GAME_NOT_FOUND`),
    onFailure: () => setUnreachable(true),
  });

  const addPatch = (apply: (game: GameView) => GameView) => {
    const id = (patchIds += 1);
    setPatches((current) => [...current, { id, apply, until: Number.MAX_SAFE_INTEGER }]);
    return id;
  };

  const settle = (id: number, version?: number) => {
    const seen = queryClient.getQueryData<Snapshot>(key)?.version ?? -1;
    setPatches((current) =>
      current.flatMap((patch) =>
        patch.id !== id
          ? [patch]
          : version === undefined || version <= seen
            ? []
            : [{ ...patch, until: version }],
      ),
    );
  };

  const game = server?.game ? patches.reduce((g, patch) => patch.apply(g), server.game) : null;
  const index = highlight?.index ?? null;
  const opened =
    game?.phase === "playing" &&
    highlight?.player === game.turn &&
    index !== null &&
    game.round.tokens[index]?.outcome === null
      ? index
      : null;

  return {
    game,
    opened,
    highlight: (index: number | null) => setHighlight({ player: server?.me ?? "", index }),
    me: server?.me ?? "",
    activities,
    offset,
    unreachable,
    addPatch,
    settle,
  };
}

export type GameSync = ReturnType<typeof useGameSync>;
