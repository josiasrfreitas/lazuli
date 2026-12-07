import assert from "node:assert/strict";
import { it } from "node:test";
import {
  availableMaterialBooks,
  materialBookOptions,
} from "../../src/features/contracts/material-book-options.js";

void it("shows the full catalog and finds every book in a track, including the sixth", () => {
  const stages = Array.from({ length: 7 }, (_unused, index) => ({
    id: String(index),
    name: `Estágio ${index + 1}`,
    internalCode: `E${index + 1}`,
    sequence: index + 1,
    trackId: index === 0 ? "outro" : "robotica",
    track: {
      name: index === 0 ? "Adultos / I.C.E." : "Robótica",
      ageGroup: "ADULT" as const,
      productLine: { name: "Cursos" },
    },
  }));
  const books = materialBookOptions(stages);
  const search = (query: string): typeof books =>
    availableMaterialBooks(books, { selected: [], id: "", query });
  assert.deepEqual(search(""), books);
  assert.deepEqual(search("robotica"), books.slice(1));
  assert.deepEqual(search("ice"), [books[0]]);
  assert.deepEqual(search("E7"), [books[6]]);
});
