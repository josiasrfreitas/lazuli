import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  maskRgBR,
  maskCpfBR,
  maskDateBR,
  maskPhoneBR,
  maskTime24,
  parseDateBR,
} from "../../src/lib/masks.js";

const FULL_DATE = "02/09/2008";

void describe("maskDateBR", () => {
  void it("inserts the separators as digits arrive and ignores anything else", () => {
    assert.equal(maskDateBR(""), "");
    assert.equal(maskDateBR("0"), "0");
    assert.equal(maskDateBR("02"), "02");
    assert.equal(maskDateBR("029"), "02/9");
    assert.equal(maskDateBR("0209"), "02/09");
    assert.equal(maskDateBR("02092008"), FULL_DATE);
    assert.equal(maskDateBR(FULL_DATE), FULL_DATE);
    assert.equal(maskDateBR("02-09-2008-99"), FULL_DATE);
  });
});

void describe("parseDateBR", () => {
  void it("returns the ISO day for a complete, real date", () => {
    assert.equal(parseDateBR(FULL_DATE), "2008-09-02");
    assert.equal(parseDateBR("29/02/2024"), "2024-02-29");
  });

  void it("accepts the minimum supported date 01/01/1900", () => {
    assert.equal(parseDateBR("01/01/1900"), "1900-01-01");
  });

  void it("accepts 01/01/2026 at the start of the supported year", () => {
    assert.equal(parseDateBR("01/01/2026"), "2026-01-01");
  });

  void it("accepts 01/12/2026 at the end of the supported year", () => {
    assert.equal(parseDateBR("01/12/2026"), "2026-12-01");
  });

  void it("rejects partial, impossible, or ancient dates", () => {
    assert.equal(parseDateBR(""), null);
    assert.equal(parseDateBR("02/09"), null);
    assert.equal(parseDateBR("31/02/2010"), null);
    assert.equal(parseDateBR("29/02/2023"), null);
    assert.equal(parseDateBR("00/01/2010"), null);
    assert.equal(parseDateBR("01/13/2010"), null);
    assert.equal(parseDateBR("01/01/1899"), null);
  });
});

void describe("maskPhoneBR", () => {
  void it("formats mobile and landline numbers as they are typed", () => {
    assert.equal(maskPhoneBR(""), "");
    assert.equal(maskPhoneBR("1"), "(1");
    assert.equal(maskPhoneBR("11"), "(11");
    assert.equal(maskPhoneBR("119"), "(11) 9");
    assert.equal(maskPhoneBR("1199999"), "(11) 9999-9");
    assert.equal(maskPhoneBR("1199998888"), "(11) 9999-8888");
    assert.equal(maskPhoneBR("11999998888"), "(11) 99999-8888");
    assert.equal(maskPhoneBR("+55 (11) 99999-8888 x"), "(55) 11999-9988");
  });
});

void it("formats time as HH:mm while preserving partial input", () => {
  for (const [raw, expected] of [
    ["", ""],
    ["1", "1"],
    ["14", "14"],
    ["143", "14:3"],
    ["1430", "14:30"],
    ["14:30", "14:30"],
    ["143099", "14:30"],
  ]) {
    assert.equal(maskTime24(raw ?? ""), expected);
  }
});

void it("groups common RG numbers and leaves other state formats intact", () => {
  assert.equal(maskRgBR("492321413"), "49.232.141-3");
  assert.equal(maskRgBR("01234567x"), "01.234.567-X");
  assert.equal(maskRgBR("49.232.141-"), "49232141");
  assert.equal(maskRgBR("49.232.141-34"), "4923214134");
  for (const value of ["", "1234567", "MG-12.345.678", "12345678901", "12.345.678-X"])
    assert.equal(maskRgBR(value), value);
});

void it("formats CPF progressively without silently truncating invalid input", () => {
  assert.equal(maskCpfBR("12345"), "123.45");
  assert.equal(maskCpfBR("12345678901"), "123.456.789-01");
  assert.equal(maskCpfBR("123456789012"), "123456789012");
});
