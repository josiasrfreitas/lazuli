import assert from "node:assert/strict";
import { it } from "node:test";

import { openSeats } from "../../src/classes/open-seats.js";

type Group = Parameters<typeof openSeats>[0][number];
const group = (id: string, [occupancy, capacity]: [number, number]): Group => ({
  id,
  name: id,
  occupancy,
  capacity,
});

void it("puts the emptiest class first and leaves the full ones out of the seats, not of the total", () => {
  const seats = openSeats([
    group("full", [10, 10]),
    group("over", [11, 10]),
    group("half", [5, 10]),
    group("empty", [1, 8]),
    group("almost", [9, 10]),
  ]);
  assert.deepEqual(
    seats.rows.map((row) => row.id),
    ["empty", "half", "almost"],
  );
  assert.deepEqual([seats.total, seats.free, seats.halfEmpty], [5, 13, 2]);
});

void it("cuts the rows to draw and never the figures", () => {
  const seats = openSeats(
    Array.from({ length: 120 }, (_row, index) => group(`class ${index}`, [1, 4])),
  );
  assert.equal(seats.rows.length, 16);
  assert.deepEqual([seats.total, seats.free, seats.halfEmpty], [120, 360, 120]);
});
