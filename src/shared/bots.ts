import * as z from "zod";

/** A bot's play style is only its prompt line: no game code branches on it. */
export const personas = {
  cautious: {
    name: "Bea",
    icon: "shield",
    style: "Bank as soon as you hold 2 points unless you are certain of the next answer.",
  },
  steady: {
    name: "Sol",
    icon: "scale",
    style: "Answer only entries you are fairly sure of. Otherwise bank.",
  },
  gambler: {
    name: "Rex",
    icon: "dice",
    style: "Never bank while entries remain. Fortune favours you.",
  },
  hunter: {
    name: "Ivy",
    icon: "crosshair",
    style: "Check the scores. Take risks when behind the leader, bank when ahead.",
  },
} as const;

export type PersonaId = keyof typeof personas;

export const personaIds = Object.keys(personas) as PersonaId[];

export const persona = z.enum(personaIds as [PersonaId, ...PersonaId[]]);
