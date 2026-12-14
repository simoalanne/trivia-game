export const rejections = [
  "GAME_FULL",
  "NAME_TAKEN",
  "GAME_FINISHED",
  "NOT_IN_GAME",
  "HOST_ONLY",
  "NOT_IN_LOBBY",
  "NOT_READY",
  "NO_CARDS",
  "NOT_YOUR_TURN",
  "TOKEN_TAKEN",
  "NOT_BETWEEN_ROUNDS",
  "NO_PLAYERS",
] as const;

export type Rejection = (typeof rejections)[number];

export class Rejected extends Error {
  constructor(readonly reason: Rejection) {
    super(reason);
  }
}
