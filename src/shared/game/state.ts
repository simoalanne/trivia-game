import * as z from "zod";

import type { PersonaId } from "../bots.ts";
import type { Media } from "../cards.ts";
import type { Locale } from "../locales.ts";
import type { Deck, Settings } from "./settings.ts";

export const MAX_PLAYERS = 4;

export const playerName = z.string().trim().min(1).max(20);

export const gameCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/);

export type Player = { id: string; name: string; seat: number; bot?: PersonaId };

export type Outcome = { result: "right" | "wrong"; by: string } | { result: "missed" } | null;

export type Token = {
  text?: string;
  media?: Media;
  answer: string;
  note?: string;
  outcome: Outcome;
};

export type Round<T = Token> = {
  cardId: number;
  prompt: string;
  language: Locale;
  choices: string[] | null;
  dropExhausted: boolean;
  tokens: T[];
  points: Record<string, number>;
  out: string[];
};

export type Clock = { startedAt: number; endsAt: number } | null;

type Table = {
  code: string;
  players: Player[];
  /** Usually seated, but a host may watch: from the lobby, or after handing their seat to a bot. */
  host: string;
  settings: Settings;
  deck: Deck;
};

type Match<T> = {
  queue: number[];
  roundNumber: number;
  round: Round<T>;
  totals: Record<string, number>;
};

export type Lobby = Table & {
  phase: "lobby";
  ready: string[];
  matching: number;
  /** Kept while the host watches from the lobby, so they sit back down under it. */
  hostName?: string;
};

export type Playing<T = Token> = Table &
  Match<T> & {
    phase: "playing";
    nextSettings: Settings;
    turn: string;
    clock: Clock;
  };

export type RoundOver<T = Token> = Table &
  Match<T> & { phase: "roundOver"; nextSettings: Settings; revealEndsAt: number };

export type Finished<T = Token> = Table & Match<T> & { phase: "finished" };

export type Game<T = Token> = Lobby | Playing<T> | RoundOver<T> | Finished<T>;
