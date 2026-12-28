import assert from "node:assert/strict";
import { test } from "node:test";

import {
  afterSignIn,
  emailedSignIn,
  signInHref,
  signInReturn,
} from "../../src/lib/sign-in-return.js";
import { experienceDestination } from "../../src/lib/staff-experience.js";

const PAGE = "/alunos/7?secao=financeiro&busca=a%26b:c";
const ORIGIN = "https://school.example";

/** What Better Auth does with an address when the emailed link is opened. */
function opened(address: string): URL {
  return new URL(decodeURIComponent(address), ORIGIN);
}

void test("signing in returns to the page that was asked for, with its search", () => {
  const login = new URL(signInHref(PAGE), ORIGIN);
  assert.equal(login.pathname, "/login");
  assert.equal(afterSignIn(signInReturn(login.searchParams.get("retorno"))), PAGE);
});

void test("without a specific page, signing in keeps opening the home page", () => {
  for (const page of [null, undefined, "/", "/?entrada=1", "/login?retorno=/alunos", "/403"]) {
    assert.equal(signInHref(page), "/login");
    assert.equal(afterSignIn(signInReturn(page)), "/?entrada=1");
  }
  assert.deepEqual(emailedSignIn(null, ORIGIN), {
    callbackURL: "/?entrada=1",
    errorCallbackURL: "/login",
  });
});

void test("a forged return never leaves this site", () => {
  const forged = [
    "https://other.example/alunos",
    "//other.example",
    String.raw`/\other.example`,
    "/.//other.example",
    "/\t/other.example",
    "javascript:alert(1)",
    "/api/auth/sign-out",
    ["/alunos", "/turmas"],
  ];
  for (const value of forged) {
    assert.equal(signInReturn(value), null, String(value));
    if (typeof value === "string")
      assert.equal(experienceDestination(value, "TEACHER"), "/professor", value);
  }
});

void test("the emailed link opens the same page, and an expired one still remembers it", () => {
  const { callbackURL, errorCallbackURL } = emailedSignIn(PAGE, ORIGIN);
  assert.equal(opened(callbackURL).href, `${ORIGIN}${PAGE}`);
  assert.equal(opened(errorCallbackURL).pathname, "/login");
  assert.equal(opened(errorCallbackURL).searchParams.get("retorno"), PAGE);
});
