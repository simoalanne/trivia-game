import { useQuery } from "@tanstack/react-query";
import {
  BookOpenIcon,
  BotIcon,
  CheckIcon,
  CrownIcon,
  EllipsisIcon,
  EyeIcon,
  PlusIcon,
  TrophyIcon,
  UserXIcon,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties, Ref } from "react";

import { personas, type PersonaId } from "../../../shared/bots.ts";
import { MAX_PLAYERS } from "../../../shared/game/state.ts";
import { standings, type GameView } from "../../../shared/game/view.ts";
import { queries } from "../../api.ts";
import { Pawn, PersonaIcon, seatColor } from "../../components/pawn.tsx";
import { useMessages } from "../../messages.ts";
import { Countdown } from "./countdown.tsx";
import { Stake } from "./stake.tsx";
import type { Activity } from "./use-game-sync.ts";

import styles from "./seats.module.css";

const menuClass =
  "inset-auto m-0 mt-2 rounded-2xl bg-board p-1 text-ink shadow-lg [position-area:bottom]";

const itemClass =
  "flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold hover:bg-ink/10 focus-visible:bg-ink/10";

/** A row of personas to pick from, closing the menu it sits in. */
function PersonaPicker({
  menu,
  label,
  offered,
  onPick,
}: {
  menu: string;
  label: string;
  offered: PersonaId[];
  onPick: (persona: PersonaId) => void;
}) {
  return (
    <fieldset aria-label={label} className="flex items-center gap-0.5 px-1">
      <BotIcon size={16} className="mr-1 text-ink/50" />
      {offered.map((persona) => (
        <button
          key={persona}
          type="button"
          popoverTarget={menu}
          popoverTargetAction="hide"
          title={personas[persona].name}
          aria-label={`${label}: ${personas[persona].name}`}
          onClick={() => onPick(persona)}
          className={itemClass}
        >
          <PersonaIcon persona={persona} size={16} />
        </button>
      ))}
    </fieldset>
  );
}

const stepIcons: Record<string, LucideIcon> = {
  thinking: EllipsisIcon,
  read_card: BookOpenIcon,
  check_scores: TrophyIcon,
  consider: EyeIcon,
};

/** A bot's step on its turn, or how sure it was of the answer it gave last. */
function BotActivity({ activity, turn }: { activity: Activity | undefined; turn: boolean }) {
  const Icon = turn && activity ? stepIcons[activity.step] : undefined;
  if (Icon) {
    return (
      <span className="absolute -right-1 -bottom-1 grid size-4 animate-pulse place-items-center rounded-full bg-board text-ink shadow-[0_0_0_2px_var(--color-table-deep)]">
        <Icon size={10} strokeWidth={3} />
      </span>
    );
  }
  if (activity?.confidence === undefined) return null;
  return (
    <span
      className="absolute inset-x-0.5 -bottom-1.5 h-1 overflow-hidden rounded-full bg-table-deep"
      title={`${activity.confidence}%`}
    >
      <span
        className="block h-full origin-left bg-token"
        style={{ scale: `${activity.confidence / 100} 1` }}
      />
    </span>
  );
}

const pillClass =
  "flex items-center gap-2 rounded-full border border-line bg-table-deep/60 py-1 pr-3 pl-1 text-sm font-semibold transition-[border-color] duration-300 group-data-active:border-(--seat) max-[720px]:pr-2.5";

export function Seats({
  game,
  me,
  offset,
  potRef,
  activities,
  onKick,
  onAddBot,
  onReplace,
}: {
  game: GameView;
  me: string;
  offset: number;
  potRef: (id: string) => Ref<HTMLSpanElement>;
  activities: Record<string, Activity>;
  onKick: (id: string) => void;
  onAddBot: (persona: PersonaId) => void;
  onReplace: (id: string, persona: PersonaId) => void;
}) {
  const t = useMessages();
  const offered =
    useQuery(queries.games.bots.queryOptions({ select: (response) => response.body })).data ?? [];
  const hosting = game.host === me;
  const lobby = game.phase === "lobby";
  const betweenRounds = lobby || game.phase === "roundOver";
  const turn = game.phase === "playing" ? game.turn : null;
  const clock = game.phase === "playing" ? game.clock : null;
  const ring = clock ? (
    <Countdown
      className={styles.ring}
      total={clock.endsAt - clock.startedAt}
      endsAt={clock.endsAt}
      offset={offset}
      hurry
    />
  ) : (
    <span className={styles.ring} />
  );
  return (
    <div className="flex flex-wrap justify-center gap-x-6.5 gap-y-3.5 px-4 max-[720px]:gap-3">
      {standings(game).map((p) => {
        const menu = `seat-${p.id}`;
        // In the lobby the host watches with the eye toggle instead, and seats bots with the add button.
        const replaceable =
          hosting && betweenRounds && !p.bot && !(lobby && p.id === me) && offered.length > 0;
        const pill = (
          <>
            <Pawn player={p}>
              {p.host && (
                <span
                  className="absolute -top-1 -left-1 grid size-3.75 place-items-center rounded-full bg-token text-token-ink shadow-[0_0_0_2px_var(--color-table-deep)]"
                  title={t.host}
                >
                  <CrownIcon size={9} fill="currentColor" />
                </span>
              )}
              {p.bot && <BotActivity activity={activities[p.id]} turn={p.id === turn} />}
              {lobby && p.ready && (
                <span className="absolute -right-1 -bottom-1 grid size-3.75 place-items-center rounded-full bg-right text-white shadow-[0_0_0_2px_var(--color-table-deep)]">
                  <CheckIcon size={9} strokeWidth={4} />
                </span>
              )}
            </Pawn>
            <span className="max-[720px]:hidden">{p.name}</span>
            {!lobby && (
              <span
                className={`${styles.total} flex items-center gap-1 font-extrabold text-token tabular-nums`}
              >
                {p.total}
              </span>
            )}
          </>
        );
        return (
          <div
            key={p.id}
            className={`${styles.seat} group grid justify-items-center gap-2.5`}
            data-active={p.id === turn || undefined}
            data-out={(turn !== null && p.out) || undefined}
            style={{ "--seat": seatColor(p.seat) } as CSSProperties}
          >
            {!lobby && (
              <span className={styles.pot} ref={potRef(p.id)}>
                {p.id === turn && ring}
                {Array.from({ length: Math.min(p.points, 10) }, (_, i) => (
                  <Stake key={i} className={styles.stacked} style={{ "--n": i } as CSSProperties} />
                ))}
              </span>
            )}
            {hosting && (p.id !== me || replaceable) ? (
              <>
                <button
                  type="button"
                  popoverTarget={menu}
                  aria-label={p.name}
                  className={`${pillClass} cursor-pointer hover:border-ink/40`}
                  style={{ anchorName: `--${menu}` } as CSSProperties}
                >
                  {pill}
                </button>
                <div
                  id={menu}
                  popover="auto"
                  className={menuClass}
                  style={{ positionAnchor: `--${menu}` } as CSSProperties}
                >
                  {replaceable && (
                    <PersonaPicker
                      menu={menu}
                      label={t.replaceWithBot}
                      offered={offered}
                      onPick={(persona) => onReplace(p.id, persona)}
                    />
                  )}
                  {p.id !== me && (
                    <button
                      type="button"
                      popoverTarget={menu}
                      popoverTargetAction="hide"
                      onClick={() => onKick(p.id)}
                      className={`${itemClass} text-wrong`}
                    >
                      <UserXIcon size={16} />
                      {t.kick}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <span className={pillClass}>{pill}</span>
            )}
          </div>
        );
      })}
      {hosting && lobby && offered.length > 0 && game.players.length < MAX_PLAYERS && (
        <div className="grid">
          <button
            type="button"
            popoverTarget="add-bot"
            aria-label={t.addBot}
            className={`${pillClass} cursor-pointer border-dashed pr-1 hover:border-ink/40`}
            style={{ anchorName: "--add-bot" } as CSSProperties}
          >
            <span className="grid size-7.5 place-items-center rounded-full text-muted">
              <PlusIcon size={14} />
            </span>
            <BotIcon size={16} className="mr-2 text-muted" />
          </button>
          <div
            id="add-bot"
            popover="auto"
            className={menuClass}
            style={{ positionAnchor: "--add-bot" } as CSSProperties}
          >
            <PersonaPicker menu="add-bot" label={t.addBot} offered={offered} onPick={onAddBot} />
          </div>
        </div>
      )}
    </div>
  );
}
