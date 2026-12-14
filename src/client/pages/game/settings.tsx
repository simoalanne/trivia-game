import { useQuery } from "@tanstack/react-query";
import { BotIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { Deck, DeckOptions, Settings as GameSettings } from "../../../shared/game/settings.ts";
import type { GameView } from "../../../shared/game/view.ts";
import { queries } from "../../api.ts";
import { messages, useMessages } from "../../messages.ts";
import { Sheet } from "./sheet.tsx";
import type { GameActions } from "./use-game-actions.ts";

const segmented =
  "inline-flex items-center gap-0.5 justify-self-start rounded-full border border-line p-[3px] *:rounded-full *:px-[11px] *:py-[7px] *:text-[13px] *:font-[650] *:text-muted *:aria-pressed:bg-board *:aria-pressed:text-ink";

const flip = <T,>(items: T[], item: T) =>
  items.includes(item) ? items.filter((i) => i !== item) : [...items, item];

type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format: (value: number) => string;
  suggested: { value: number; label: string; pressed: boolean }[];
  onCommit: (value: number) => void;
  /** Why the setting doesn't apply right now, shown in place of the value. */
  off?: { icon: ReactNode; reason: string };
};

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  suggested,
  onCommit,
  off,
}: SliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <fieldset className="grid gap-2.5 disabled:opacity-50" disabled={Boolean(off)}>
      <legend className="contents">
        <span className="flex items-baseline justify-between text-sm font-semibold">
          {label}
          {off ? (
            <span className="text-muted" title={off.reason} aria-label={off.reason}>
              {off.icon}
            </span>
          ) : (
            <output className="text-muted tabular-nums">{format(shown)}</output>
          )}
        </span>
      </legend>
      <input
        type="range"
        className="w-full accent-token"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={max <= min}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <div className={segmented}>
        {suggested.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={option.pressed}
            disabled={option.value > max}
            onClick={() => onCommit(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Chips<T extends string | number>({
  label,
  options,
  picked,
  name,
  onChange,
  least = 2,
}: {
  label: string;
  options: readonly T[];
  picked: T[];
  name: (option: T) => string;
  onChange: (picked: T[]) => void;
  least?: number;
}) {
  if (options.length < least) return null;
  return (
    <fieldset>
      <legend className="mb-2.5 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className="rounded-full border border-line px-[11px] py-1.5 text-[13px] font-[650] text-muted aria-pressed:border-board aria-pressed:bg-board aria-pressed:text-ink"
            aria-pressed={picked.includes(option)}
            onClick={() => onChange(flip(picked, option))}
          >
            {name(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

type SettingsProps = {
  bots: boolean;
  settings: GameSettings;
  deck: Deck;
  matching: number;
  options: DeckOptions;
  readOnly: boolean;
  deckLocked: boolean;
  note: string;
  className: string;
  children: ReactNode;
  onSettings: (change: Partial<GameSettings>) => void;
  onDeck: (deck: Deck) => void;
};

function Settings({
  bots,
  settings,
  deck,
  matching,
  options,
  readOnly,
  deckLocked,
  note,
  className,
  children,
  onSettings,
  onDeck,
}: SettingsProps) {
  const t = useMessages();
  const setDeck = (change: Partial<Deck>) => onDeck({ ...deck, ...change });
  const seconds = (value: number) => (value ? `${value}s` : t.off);
  const points = (value: number) => (value ? String(value) : t.off);

  return (
    <Sheet
      label={t.settings}
      note={note}
      trigger={children}
      className={className}
      readOnly={readOnly}
    >
      <Slider
        label={t.turnTimer}
        value={settings.turnSeconds}
        min={0}
        max={120}
        step={5}
        format={seconds}
        suggested={[0, 20, 40, 60].map((value) => ({
          value,
          label: seconds(value),
          pressed: settings.turnSeconds === value,
        }))}
        onCommit={(turnSeconds) => onSettings({ turnSeconds })}
        off={bots ? { icon: <BotIcon size={16} />, reason: t.noTimerWithBots } : undefined}
      />
      <Slider
        label={t.revealSeconds}
        value={settings.revealSeconds}
        min={2}
        max={60}
        format={(value) => `${value}s`}
        suggested={[4, 10, 20, 30].map((value) => ({
          value,
          label: `${value}s`,
          pressed: settings.revealSeconds === value,
        }))}
        onCommit={(revealSeconds) => onSettings({ revealSeconds })}
      />
      <Slider
        label={t.targetScore}
        value={settings.targetScore}
        min={0}
        max={100}
        step={5}
        format={points}
        suggested={[0, 10, 20, 30].map((value) => ({
          value,
          label: points(value),
          pressed: settings.targetScore === value,
        }))}
        onCommit={(targetScore) => onSettings({ targetScore })}
      />
      <fieldset className="grid gap-2.5">
        <legend className="mb-2.5 text-sm font-semibold">{t.openPlay}</legend>
        <div className={segmented}>
          {(["MATCH", "TYPE"] as const).map((play) => (
            <button
              key={play}
              type="button"
              aria-pressed={settings.openPlay === play}
              onClick={() => onSettings({ openPlay: play })}
            >
              {t.openPlays[play]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={deckLocked} className="grid gap-6">
        <Slider
          label={t.rounds}
          value={Math.min(deck.rounds ?? matching, matching)}
          min={1}
          max={matching}
          format={(value) => (value >= matching ? `${t.all} ${matching}` : String(value))}
          suggested={[
            ...[5, 10, 20].map((value) => ({
              value,
              label: String(value),
              pressed: deck.rounds === value,
            })),
            { value: matching, label: t.all, pressed: deck.rounds === null },
          ]}
          onCommit={(value) => setDeck({ rounds: value >= matching ? null : value })}
        />
        <fieldset className="grid gap-2.5">
          <legend className="mb-2.5 text-sm font-semibold">{t.difficulty}</legend>
          <div className={segmented}>
            {(["EASY", "MEDIUM", "HARD"] as const).map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={deck.difficulties.includes(level)}
                onClick={() => setDeck({ difficulties: flip(deck.difficulties, level) })}
              >
                {t.difficulties[level]}
              </button>
            ))}
          </div>
        </fieldset>
        <Chips
          label={t.cardType}
          options={options.kinds}
          picked={deck.kinds}
          name={(kind) => t.kinds[kind]}
          onChange={(kinds) => setDeck({ kinds })}
        />
        <Chips
          label={t.content}
          options={options.media}
          picked={deck.media}
          name={(kind) => t.mediaKinds[kind]}
          onChange={(media) => setDeck({ media })}
        />
        <Chips
          label={t.language}
          options={options.languages}
          picked={deck.languages}
          name={(language) => messages[language].languageName}
          onChange={(languages) => setDeck({ languages })}
        />
        <Chips
          label={t.topics}
          options={options.topics}
          picked={deck.tags}
          name={(tag) => tag}
          onChange={(tags) => setDeck({ tags })}
        />
        {options.collections.length > 0 && (
          <details className="group">
            <summary className="cursor-pointer text-sm font-semibold text-muted group-open:mb-4">
              {t.advanced}
            </summary>
            <Chips
              label={t.collections}
              options={options.collections.map((collection) => collection.id)}
              picked={deck.collections}
              name={(id) => {
                const collection = options.collections.find((c) => c.id === id);
                return collection ? `${collection.name} · ${collection.cards}` : String(id);
              }}
              onChange={(collections) => setDeck({ collections })}
              least={1}
            />
          </details>
        )}
      </fieldset>
    </Sheet>
  );
}

const noOptions: DeckOptions = { topics: [], languages: [], kinds: [], media: [], collections: [] };

export function SettingsButton({
  game,
  isHost,
  actions,
  className,
  children,
}: {
  game: GameView;
  isHost: boolean;
  actions: GameActions;
  className: string;
  children: ReactNode;
}) {
  const t = useMessages();
  const options =
    useQuery(queries.games.options.queryOptions({ select: (response) => response.body })).data ??
    noOptions;
  const lobby = game.phase === "lobby";
  const finished = game.phase === "finished";
  return (
    <Settings
      bots={game.players.some((p) => p.bot)}
      settings={
        game.phase === "playing" || game.phase === "roundOver" ? game.nextSettings : game.settings
      }
      deck={game.deck}
      matching={game.phase === "lobby" ? game.matching : game.queue.length}
      options={options}
      readOnly={finished || !isHost}
      deckLocked={!lobby}
      note={
        !isHost
          ? t.settingsHostOnly
          : lobby
            ? t.settingsBeforeGame
            : finished
              ? t.settingsLocked
              : t.settingsNextCard
      }
      className={className}
      onSettings={actions.changeSettings}
      onDeck={actions.changeDeck}
    >
      {children}
    </Settings>
  );
}
