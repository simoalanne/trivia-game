import { expect, test } from "bun:test";

import { matches } from "./answers.ts";

test("answers match ignoring case, spacing, punctuation and accents, but not spelling", () => {
  expect(matches("Jean-Paul Sartre", "  jean paul sartre!")).toBe(true);
  expect(matches("St. Petersburg", "st petersburg")).toBe(true);
  expect(matches("Rock 'n' Roll", "rock-n-roll")).toBe(true);
  expect(matches("Hämeenlinna", "HÄMEENLINNA")).toBe(true);
  expect(matches("Hämeenlinna", "Hameenlinna")).toBe(true);
  expect(matches("Dvořák", "dvorak")).toBe(true);
  expect(matches("1984", "1984.")).toBe(true);
  expect(matches("Sartre", "Satre")).toBe(false);
  expect(matches("New York", "Newyork")).toBe(false);
});

test("one extra word before or after the answer still counts, but not an extra number", () => {
  expect(matches("Neymar", "Neymar Jr.")).toBe(true);
  expect(matches("Inter", "inter milan")).toBe(true);
  expect(matches("Doe", "John Doe")).toBe(true);
  expect(matches("St. Petersburg", "Saint St Petersburg")).toBe(true);
  expect(matches("Doe", "John Q Doe")).toBe(false);
  expect(matches("Doe", "John Doe Jr")).toBe(false);
  expect(matches("1917", "1917 1918")).toBe(false);
  expect(matches("Neymar", "Neymarjr")).toBe(false);
});

// The bot prompt tells models to give the full name because of this asymmetry: keep them in step.
test("an extra word is forgiven but a missing one is not", () => {
  expect(matches("Beatles", "The Beatles")).toBe(true);
  expect(matches("The Beatles", "Beatles")).toBe(false);
});
