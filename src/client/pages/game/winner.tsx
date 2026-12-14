import { standings, type GameView } from "../../../shared/game/view.ts";
import { Pawn } from "../../components/pawn.tsx";
import { useLocale, useMessages } from "../../messages.ts";
import type { GameActions } from "./use-game-actions.ts";

export function Winner({
  game,
  actions,
  watching,
}: {
  game: GameView;
  actions: GameActions;
  watching: boolean;
}) {
  const t = useMessages();
  const locale = useLocale();
  const seated = standings(game);
  const best = Math.max(...seated.map((p) => p.total));
  const winners = seated.filter((p) => p.total === best);
  return (
    <>
      <p className="text-[12px] font-bold tracking-[0.16em] uppercase opacity-60">
        {winners.length > 1 ? t.tie : t.winner}
      </p>
      <p className="flex flex-wrap justify-center gap-1.5">
        {winners.map((p) => (
          <Pawn key={p.id} player={p} />
        ))}
      </p>
      <p className="-mt-1 font-display text-[clamp(36px,18cqw,64px)] leading-[0.9] font-extrabold tabular-nums">
        {best}
      </p>
      {watching ? (
        <a className="btn mt-2 inline-block bg-ink text-board" href={`/${locale}`}>
          {t.backToStart}
        </a>
      ) : (
        <button
          type="button"
          className="btn mt-2 bg-ink text-board"
          disabled={actions.leaving}
          onClick={actions.leave}
        >
          {t.backToStart}
        </button>
      )}
    </>
  );
}
