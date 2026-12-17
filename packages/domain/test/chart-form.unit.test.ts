import assert from "node:assert/strict";
import { test } from "node:test";
import { namesCrowd, sharesOneWhole } from "../src/index.js";

const names = (count: number, name: string): string[] => Array.from({ length: count }, () => name);

void test("only percentages that add up to their whole are parts of one total", () => {
  const percent = { name: "parte", unit: "%" };
  assert.equal(sharesOneWhole(percent, [60, 40]), true);
  assert.equal(sharesOneWhole(percent, [90, 85]), false);
  assert.equal(sharesOneWhole({ name: "parte", unit: "ratio" }, [0.25, 0.75]), true);
  assert.equal(sharesOneWhole({ name: "parte", unit: "ratio" }, [0.9, 0.85]), false);
});

void test("parts rounded to whole points still make the whole, a missing part does not", () => {
  const percent = { name: "parte", unit: "percent" };
  assert.equal(sharesOneWhole(percent, [14, 14, 14, 14, 14, 14, 14]), true);
  assert.equal(sharesOneWhole(percent, [17, 17, 17, 17, 17, 17]), true);
  assert.equal(sharesOneWhole(percent, [60, 35]), false);
});

void test("a percentage known only by its name is held to either scale, an amount to none", () => {
  assert.equal(sharesOneWhole({ name: "frequencia" }, [90, 85]), false);
  assert.equal(sharesOneWhole({ name: "media_pct" }, [0.5, 0.5]), true);
  assert.equal(sharesOneWhole({ name: "alunos" }, [90, 85]), true);
  assert.equal(sharesOneWhole({ name: "percentual_reais", unit: "reais" }, [90, 85]), true);
});

void test("many names, or several long ones, do not fit under bars", () => {
  assert.equal(namesCrowd(names(12, "Curto")), false);
  assert.equal(namesCrowd(names(13, "Curto")), true);
  assert.equal(namesCrowd(names(6, "Professor Exemplo")), false);
  assert.equal(namesCrowd(names(7, "Professor Exemplo")), true);
});
