import assert from "node:assert/strict";
import { it } from "node:test";
import {
  availableMaterialBooks,
  materialBookOptions,
} from "../../src/features/contracts/material-book-options.js";

void it("shows the full catalog and finds every book in a track, including the sixth", () => {
  const stages = Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    name: `Estágio ${i + 1}`,
    internalCode: `E${i + 1}`,
    sequence: i + 1,
    trackId: i === 0 ? "outro" : "robotica",
    track: {
      name: i === 0 ? "Adultos / I.C.E." : "Robótica",
      ageGroup: "ADULT" as const,
      productLine: { name: "Cursos" },
    },
  }));
  const books = materialBookOptions(stages);
  const search = (query: string) => availableMaterialBooks(books, { selected: [], id: "", query });
  assert.deepEqual(search(""), books);
  assert.deepEqual(search("robotica"), books.slice(1));
  assert.deepEqual(search("ice"), [books[0]]);
  assert.deepEqual(search("E7"), [books[6]]);
});
