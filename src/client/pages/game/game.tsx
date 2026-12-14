import { isDefinedError } from "@better-rest/core";
import {
  EyeIcon,
  FlagIcon,
  RectangleVerticalIcon,
  SlidersHorizontalIcon,
  UserPlusIcon,
} from "lucide-react";
import { useEffect, useState, type CSSProperties, type KeyboardEvent } from "react";

import { standings } from "../../../shared/game/view.ts";
import { client } from "../../api.ts";
import { playClip, stopClip } from "../../components/audio-clip.ts";
import { Board, Token } from "../../components/board.tsx";
import { Footer } from "../../components/footer.tsx";
import { Header } from "../../components/header.tsx";
import { seatColor } from "../../components/pawn.tsx";
import { appName, useLocale, useMessages, type Messages } from "../../messages.ts";
import { announce } from "./announce.ts";
import { AnswerControls } from "./answering.tsx";
import { ChipFlights, plotFlights, type Flight } from "./chip-flights.tsx";
import { Countdown } from "./countdown.tsx";
import { InviteButton } from "./invite-button.tsx";
import { LeaveButton } from "./leave-button.tsx";
import { LobbyControls } from "./lobby.tsx";
import { Rules } from "./rules.tsx";
import { Seats } from "./seats.tsx";
import { SettingsButton } from "./settings.tsx";
import { useAnchors } from "./use-anchors.ts";
import { useBriefly } from "./use-briefly.ts";
import { useGameActions } from "./use-game-actions.ts";
import { useGameSync } from "./use-game-sync.ts";
import { fromKeyboard, useKeyboardTracking } from "./use-keyboard-tracking.ts";
import { Winner } from "./winner.tsx";

const placeholders = Array.from({ length: 10 }, () => ({
  text: "",
  media: null,
  answer: null,
  note: null,
  outcome: null,
}));

function describe(error: unknown, t: Messages) {
  if (isDefinedError(error, client.games) && error.code === "ACTION_REJECTED") {
    return t.rejections[error.data.reason];
  }
  return t.unreachable;
}

export function GamePage({
  code,
  watching,
  onInvite,
}: {
  code: string;
  watching: boolean;
  onInvite: () => void;
}) {
  const t = useMessages();
  const locale = useLocale();
  const onNotSeated = () =>
    client.games
      .session()
      .then(
        ({ body }) =>
          body && body.code !== code ? location.replace(`/${locale}/g/${body.code}`) : onInvite(),
        onInvite,
      );
  const [toast, show] = useBriefly<string>(1800);
  const [cursor, setCursor] = useState(0);
  const [news, setNews] = useState("");
  const [flights, setFlights] = useState<Flight[]>([]);
  const anchors = useAnchors();
  const sync = useGameSync(code, watching, {
    onChange: (before, after, me) => {
      const plotted = plotFlights(before, after, anchors);
      if (plotted.length) setFlights((current) => [...current, ...plotted]);
      const said = announce(before, after, me, t);
      if (said) setNews(said);
    },
    onNotSeated,
  });
  const { game, me, offset, unreachable, opened } = sync;
  const actions = useGameActions(code, sync, (error) => show(describe(error, t)));

  useKeyboardTracking();
  const playing = game?.phase === "playing" ? game : null;
  const round = game && game.phase !== "lobby" ? game.round : null;

  const mine = playing?.turn === me;
  const unanswered = round?.tokens.flatMap((token, i) => (token.outcome ? [] : [i])) ?? [];
  const current = unanswered.includes(cursor)
    ? cursor
    : (unanswered.find((i) => i > cursor) ?? unanswered[0] ?? 0);
  const resolved = (round?.tokens.length ?? 0) - unanswered.length;

  useEffect(() => {
    if (opened === null) return;
    anchors
      .get(`token:${opened}`)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [anchors, opened]);

  useEffect(() => {
    if (!mine || opened !== null || !fromKeyboard()) return;
    const active = document.activeElement;
    if (active && active !== document.body && !anchors.get("actions")?.contains(active)) return;
    anchors.get(`token:${current}`)?.focus();
  }, [anchors, mine, opened, resolved, current]);

  if (!game) {
    return (
      <div className="shell" aria-busy="true">
        {unreachable && <p className="hint">{t.unreachable}</p>}
      </div>
    );
  }

  const seated = standings(game);
  const meP = seated.find((p) => p.id === me);
  const hosting = game.host === me;
  const turnPlayer = seated.find((p) => p.id === playing?.turn) ?? null;
  const lobby = game.phase === "lobby";
  const finished = game.phase === "finished";

  const onHandKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = unanswered.indexOf(current);
    const moves: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: unanswered.length - 1,
    };
    const step = moves[event.key];
    if (step === undefined || !unanswered.length) return;
    event.preventDefault();
    const index = unanswered[(step + unanswered.length) % unanswered.length] ?? current;
    setCursor(index);
    anchors.get(`token:${index}`)?.focus();
  };

  const status = game.phase !== "lobby" && (
    <div className="flex gap-2.5 @max-[520px]:order-1 @max-[520px]:basis-full @max-[520px]:border-b @max-[520px]:border-line @max-[520px]:pb-2.5">
      <SettingsButton game={game} isHost={hosting} actions={actions} className="pill">
        <SlidersHorizontalIcon />
      </SettingsButton>
      <span className="pill tabular-nums" title={t.rounds}>
        <RectangleVerticalIcon />
        {game.roundNumber}/{game.queue.length}
      </span>
      {game.settings.targetScore > 0 && (
        <span className="pill tabular-nums" title={t.targetScore}>
          <FlagIcon />
          {game.settings.targetScore}
        </span>
      )}
    </div>
  );

  const centre =
    game.phase === "lobby" ? (
      meP || hosting ? (
        <LobbyControls game={game} me={meP} isHost={hosting} actions={actions} />
      ) : (
        <EyeIcon size={28} className="text-ink/40" aria-label={t.watching} />
      )
    ) : finished ? (
      <Winner game={game} actions={actions} watching={watching} />
    ) : (
      round && (
        <>
          <p className="prompt">{round.prompt}</p>
          {game.phase === "roundOver" && (
            <Countdown
              className="absolute right-4 bottom-[7px] left-4 h-[3px] origin-left rounded-xs bg-missed [scale:var(--left)_1]"
              total={game.settings.revealSeconds * 1000}
              endsAt={game.revealEndsAt}
              offset={offset}
            />
          )}
        </>
      )
    );

  return (
    <div
      className="shell max-w-none [--board-width:min(100%,1900px)]"
      style={{ "--me": meP ? seatColor(meP.seat) : undefined } as CSSProperties}
    >
      <title>{`${code} · ${appName}`}</title>
      <Header
        path={`/g/${code}${watching ? "/watch" : ""}`}
        start={
          <>
            {(watching || !meP) && (
              <span className="pill" title={t.watching}>
                <EyeIcon />
              </span>
            )}
            {status}
          </>
        }
        className="@container mx-auto w-(--board-width)"
      >
        <Rules className="pill w-[34px] justify-center px-0" />
        <InviteButton
          code={code}
          onCopied={() => setNews(t.inviteCopied)}
          onCopyFailed={(link) => show(`${t.inviteLink}: ${link}`)}
        />
        {watching ? (
          <a className="pill" href={`/${locale}/g/${code}`} aria-label={t.joinGame}>
            <UserPlusIcon />
          </a>
        ) : (
          <LeaveButton leaving={actions.leaving} onLeave={actions.leave} />
        )}
      </Header>

      <main className="grid flex-1 content-start gap-4">
        <Board
          key={game.phase === "lobby" ? "lobby" : game.roundNumber}
          promptRef={anchors.ref("prompt")}
          handRef={anchors.ref("hand")}
          phase={game.phase}
          turn={mine ? "mine" : playing ? "idle" : undefined}
          centre={centre}
          seats={
            <Seats
              game={game}
              me={me}
              offset={offset}
              potRef={(id) => anchors.ref(`pot:${id}`)}
              activities={sync.activities}
              onKick={actions.kick}
              onAddBot={actions.addBot}
              onReplace={actions.replace}
            />
          }
          onKeyDown={onHandKey}
        >
          {lobby &&
            placeholders.map((token, index) => (
              <Token key={index} token={token} index={index} disabled />
            ))}
          {!lobby &&
            round?.tokens.map((token, index) => {
              const isOpen = opened === index;
              const { media, outcome } = token;
              const by = isOpen
                ? turnPlayer
                : outcome && "by" in outcome
                  ? seated.find((p) => p.id === outcome.by)
                  : null;
              return (
                <Token
                  key={index}
                  ref={anchors.ref(`token:${index}`)}
                  token={token}
                  index={index}
                  by={by}
                  open={isOpen}
                  tabIndex={index === current ? 0 : -1}
                  disabled={!mine || outcome !== null}
                  onClick={() => {
                    setCursor(index);
                    stopClip();
                    if (!isOpen && media?.kind === "AUDIO") playClip(media.url);
                    actions.open(isOpen ? null : index);
                  }}
                />
              );
            })}
        </Board>

        <AnswerControls
          ref={anchors.ref("actions")}
          game={game}
          me={meP}
          myTurn={mine}
          opened={opened}
          actions={actions}
          onCancel={setCursor}
        />
      </main>

      {lobby && <Footer />}
      {toast && (
        <output className="fixed top-[calc(14px+env(safe-area-inset-top))] left-1/2 z-30 -translate-x-1/2 rounded-full bg-board px-3.5 py-2 text-[13px] font-semibold text-ink">
          {toast}
        </output>
      )}
      <ChipFlights
        flights={flights}
        onLanded={(id) => setFlights((current) => current.filter((flight) => flight.id !== id))}
      />
      <p className="sr-only" aria-live="polite">
        {news}
      </p>
    </div>
  );
}
