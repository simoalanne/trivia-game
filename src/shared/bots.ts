import * as z from "zod";

/** A bot's play style is only its prompt line and temperature: no game code branches on it. */
export const personas = {
  cautious: {
    name: "Bea",
    icon: "shield",
    temperature: 0.3,
    style: "Bank as soon as you hold 2 points unless you are certain of the next answer.",
  },
  steady: {
    name: "Sol",
    icon: "scale",
    temperature: 0.5,
    style: "Answer only entries you are fairly sure of. Otherwise bank.",
  },
  gambler: {
    name: "Rex",
    icon: "dice",
    temperature: 0.9,
    style: "Never bank while entries remain. Fortune favours you.",
  },
  hunter: {
    name: "Ivy",
    icon: "crosshair",
    temperature: 0.6,
    style: "Check the scores. Take risks when behind the leader, bank when ahead.",
  },
} as const;

export type PersonaId = keyof typeof personas;

export const personaIds = Object.keys(personas) as PersonaId[];

export const persona = z.enum(personaIds as [PersonaId, ...PersonaId[]]);
