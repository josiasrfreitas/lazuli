import assert from "node:assert/strict";
import test from "node:test";

import {
  appendCurrencyDigit,
  formatCurrencyCents,
  parseCurrencyDigits,
  readWrittenAmount,
  removeCurrencyDigit,
} from "../../src/lib/currency-input-value";

const SAMPLE_CENTS = 123_456;
const THREE_DIGIT_CENTS = 123;
const TWELVE_CENTS = 12;

void test("each digit shifts the BRL value by one centavo place", () => {
  const one = appendCurrencyDigit(null, "1");
  const twelve = appendCurrencyDigit(one, "2");
  const oneTwentyThree = appendCurrencyDigit(twelve, "3");

  assert.equal(one, 1);
  assert.equal(formatCurrencyCents(one).replaceAll(/\s/gu, " "), "R$ 0,01");
  assert.equal(twelve, TWELVE_CENTS);
  assert.equal(formatCurrencyCents(oneTwentyThree).replaceAll(/\s/gu, " "), "R$ 1,23");
  assert.equal(formatCurrencyCents(SAMPLE_CENTS).replaceAll(/\s/gu, " "), "R$ 1.234,56");
  assert.equal(formatCurrencyCents(Number.MAX_SAFE_INTEGER), "R$ 90.071.992.547.409,91");
});

void test("pasted BRL text, deletion, and empty values preserve integer centavos", () => {
  assert.equal(parseCurrencyDigits("R$ 1.234,56"), SAMPLE_CENTS);
  assert.equal(parseCurrencyDigits("1"), 1);
  assert.equal(parseCurrencyDigits(""), null);
  for (const invalid of ["abc", "2e3", "-15", "R$ 1O,00"])
    assert.equal(parseCurrencyDigits(invalid), undefined);
  assert.equal(parseCurrencyDigits("999999999999999999999"), undefined);
  assert.equal(appendCurrencyDigit(Number.MAX_SAFE_INTEGER, "9"), Number.MAX_SAFE_INTEGER);
  assert.equal(removeCurrencyDigit(THREE_DIGIT_CENTS), TWELVE_CENTS);
  assert.equal(removeCurrencyDigit(1), null);
  assert.equal(formatCurrencyCents(0), "R$ 0,00");
  assert.equal(formatCurrencyCents(null), "");
});

void test("an amount that arrives whole means what is written, and says when it is unsure", () => {
  const sure: [string, number][] = [
    ["R$ 25", 2500],
    ["R$ 25,00", 2500],
    ["25.00", 2500],
    ["25,5", 2550],
    ["1.234", 123_400],
    ["R$ 1.234,56", SAMPLE_CENTS],
    ["1,234.56", SAMPLE_CENTS],
    ["2500", 2500],
  ];
  for (const [text, cents] of sure)
    assert.deepEqual(readWrittenAmount(text), { cents, doubtful: false }, text);
  const unsure: [string, number][] = [
    ["-25", 2500],
    ["25,678", 2568],
    [" 25 ", 25],
    ["25\n30", 25],
    ["R$ 25\nR$ 30", 2500],
  ];
  for (const [text, cents] of unsure)
    assert.deepEqual(readWrittenAmount(text), { cents, doubtful: true }, text);
  for (const text of ["abc", "12a34", "2e3", "R$ 1O,00"])
    assert.equal(readWrittenAmount(text), undefined, text);
  assert.equal(readWrittenAmount("  "), null);
});
