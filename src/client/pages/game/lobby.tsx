import { CheckIcon, EyeIcon, SlidersHorizontalIcon } from "lucide-react";

import { MAX_PLAYERS, type Lobby } from "../../../shared/game/state.ts";
import { standings, type Standing } from "../../../shared/game/view.ts";
import { useMessages } from "../../messages.ts";
import { SettingsButton } from "./settings.tsx";
import type { GameActions } from "./use-game-actions.ts";

export function LobbyControls({
  game,
  me,
  isHost,
  actions,
}: {
  game: Lobby;
  /** Missing for a host who is watching. */
  me: Standing | undefined;
  isHost: boolean;
  actions: GameActions;
}) {
  const t = useMessages();
  const seated = standings(game);
  const allReady = seated.length > 0 && seated.every((p) => p.ready);
  const host = seated.find((p) => p.host);
  return (
    <>
      <SettingsButton game={game} isHost={isHost} actions={actions} className="pill h-11 px-3.5">
        <SlidersHorizontalIcon />
      </SettingsButton>
      {me && (
        <button
          type="button"
          className="group inline-flex items-center gap-2.25 rounded-full border border-ink/20 py-2.25 pr-4 pl-2.5 font-bold aria-pressed:border-right"
          aria-pressed={me.ready}
          onClick={() => actions.setReady(!me.ready)}
        >
          <span className="grid size-5 place-items-center rounded-full border-[1.5px] border-muted text-white [transition:0.15s] group-aria-pressed:border-right group-aria-pressed:bg-right [&_svg]:opacity-0 group-aria-pressed:[&_svg]:opacity-100">
            <CheckIcon size={12} strokeWidth={3} />
          </span>
          {t.ready}
        </button>
      )}
      {isHost && (
        <button
          type="button"
          className="pill h-11 px-3.5 disabled:opacity-40 aria-pressed:border-token aria-pressed:text-token"
          aria-pressed={!me}
          aria-label={t.watching}
          title={t.watching}
          disabled={!me && seated.length >= MAX_PLAYERS}
          onClick={() => actions.setWatching(Boolean(me))}
        >
          <EyeIcon />
        </button>
      )}
      {isHost ? (
        game.matching ? (
          <button
            type="button"
            className="btn bg-token text-token-ink"
            disabled={!allReady || actions.starting}
            onClick={actions.start}
          >
            {t.start}
          </button>
        ) : (
          <p className="hint">{t.noCards}</p>
        )
      ) : (
        allReady &&
        host && (
          <p className="hint">
            {host.name} {t.startsTheGame}
          </p>
        )
      )}
      {seated.length > 0 && !allReady && <p className="hint">{t.waitingForReady}</p>}
    </>
  );
}
