// ORCA_CLI_COMMAND=... node scripts/benchmark-teacher-navigation.mjs <authenticated-page-id> <rounds> [immediate|settled]
import { env } from "node:process";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const { ORCA_CLI_COMMAND: orcaCommand } = env;
const pollMs = 400;
const timeoutMs = 90_000;
const maxAttempts = 3;
const waitSelector = "--selector";
const [page, count = "4", condition = "immediate"] = process.argv.slice(2);
const rounds = Number(count);
if (
  !page ||
  !Number.isInteger(rounds) ||
  rounds < 1 ||
  !orcaCommand ||
  !["immediate", "settled"].includes(condition)
) {
  throw new Error(
    "Set ORCA_CLI_COMMAND and supply an authenticated Orca page ID and positive round count.",
  );
}
const teacherLinks = 'a[href^="/professores/"]';
function orca(...args) {
  const command = spawnSync(orcaCommand, [...args, "--page", page, "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (command.error) throw command.error;
  if (!command.stdout) throw new Error("Orca returned no response");
  const response = JSON.parse(command.stdout);
  if (!response.ok) throw new Error(response.error.code);
  return response.result;
}
function evaluate(expression) {
  return JSON.parse(orca("eval", "--expression", "[" + expression + "]").result)[0];
}

// Executed in the page. Return timings only. The navigation must originate from a real click.
function hasAlert(overview) {
  return overview
    ? overview.querySelector('[role="alert"]')
    : globalThis.document.querySelector('[role="alert"]')?.textContent.trim();
}
function recordFeedback(sample, { start, elapsed, overview, skeleton }) {
  const status = [...globalThis.document.querySelectorAll('[role="status"]')].some((element) =>
    element.textContent.includes("Abrindo ficha"),
  );
  if ((overview || skeleton || status) && sample.feedbackMs === undefined) {
    sample.feedbackMs = elapsed;
    globalThis.requestAnimationFrame(() => {
      sample.feedbackFrameMs = Math.round(globalThis.performance.now() - start);
    });
  }
}
function metricsReady(overview) {
  return (
    overview?.querySelector('[aria-busy="false"]') &&
    !overview.querySelector('[data-loading="true"]')
  );
}
function recordState(sample, start) {
  const elapsed = Math.round(globalThis.performance.now() - start);
  const overview = globalThis.document.querySelector('[data-section="visao-geral"]');
  if (overview) sample.overviewMs ??= elapsed;
  const skeleton = globalThis.document.querySelector('[aria-label="Carregando docente"]');
  recordFeedback(sample, { start, elapsed, overview, skeleton });
  if (
    overview &&
    !skeleton &&
    globalThis.document.querySelector('[aria-label="Editar cadastro"]:not(:disabled)')
  ) {
    sample.headerMs ??= elapsed;
  }
  if (hasAlert(overview)) {
    sample.error = true;
    return;
  }
  if (metricsReady(overview)) {
    sample.metricsMs ??= elapsed;
  }
}
function recordResources(sample, start) {
  const resources = globalThis.performance
    .getEntriesByType("resource")
    .filter((entry) => entry.startTime >= start);
  const routes = resources.filter((entry) =>
    new globalThis.URL(entry.name).searchParams.has("_rsc"),
  );
  sample.destinationRequests = routes
    .filter((entry) => new globalThis.URL(entry.name).pathname === globalThis.location.pathname)
    .map((entry) => ({
      startMs: Math.round(entry.startTime - start),
      firstByteMs: Math.round(entry.responseStart - entry.startTime),
      durationMs: Math.round(entry.duration),
    }));
  sample.routeRequests = routes.length;
  sample.otherRouteRequests = routes.filter(
    (entry) => new globalThis.URL(entry.name).pathname !== globalThis.location.pathname,
  ).length;
  sample.reads = resources.flatMap((entry) => {
    const procedure = new globalThis.URL(entry.name).pathname.split("/api/trpc/")[1];
    if (
      !procedure
        ?.split(",")
        .some((name) => ["teachers.profile", "teachers.byId", "teachers.metrics"].includes(name))
    )
      return [];
    return [
      {
        procedure,
        startMs: Math.round(entry.startTime - start),
        firstByteMs: Math.round(entry.responseStart - entry.startTime),
        durationMs: Math.round(entry.duration),
        bytes: entry.encodedBodySize,
      },
    ];
  });
}
function observeClick(selector) {
  delete globalThis.teacherNavigationSample;
  globalThis.document.querySelector(selector).addEventListener(
    "click",
    (event) => {
      const start = globalThis.performance.now();
      const sample = (globalThis.teacherNavigationSample = { trusted: event.isTrusted });
      const observer = new globalThis.MutationObserver(() => {
        recordState(sample, start);
        if (sample.error || (sample.headerMs !== undefined && sample.metricsMs !== undefined)) {
          observer.disconnect();
          sample.done = true;
          recordResources(sample, start);
        }
      });
      observer.observe(globalThis.document.body, {
        childList: true,
        attributes: true,
        subtree: true,
        characterData: true,
      });
    },
    { once: true, capture: true },
  );
  return true;
}

function listScoresReady() {
  const httpOk = 200;
  const received = globalThis.performance
    .getEntriesByType("resource")
    .some(
      (entry) =>
        new globalThis.URL(entry.name).pathname.includes("teachers.listScores") &&
        entry.responseStatus === httpOk,
    );
  const cells = [...globalThis.document.querySelectorAll("tbody td")];
  return received && cells.length > 0 && !cells.some((cell) => cell.textContent.trim() === "…");
}

const list = evaluate("location.origin") + "/professores";
orca("goto", "--url", list);
orca("wait", waitSelector, teacherLinks);
const paths = evaluate(
  "Array.from(document.querySelectorAll(" +
    JSON.stringify(teacherLinks) +
    "), a => new URL(a.href).pathname)",
);
if (paths.length === 0 || new Set(paths).size !== paths.length)
  throw new Error("Expected distinct teacher records on the visible page.");
async function waitForScores() {
  const deadline = Date.now() + timeoutMs;
  do {
    if (evaluate("(" + listScoresReady.toString() + ")()")) return true;
    await delay(pollMs);
  } while (Date.now() < deadline);
  return false;
}
async function clickRecord(selector) {
  for (let attempt = 1; ; attempt++) {
    const snapshot = orca("snapshot", waitSelector, selector, "--interactive");
    const ref = /ref=(e\d+)/u.exec(JSON.stringify(snapshot))?.[1];
    if (!ref) throw new Error("Teacher link missing from snapshot");
    try {
      orca("click", "--expect-url", list, "--element", "@" + ref);
      break;
    } catch (error) {
      // Only retry if the event was never dispatched and the list is still current.
      if (evaluate("Boolean(globalThis.teacherNavigationSample)")) break;
      if (attempt >= maxAttempts || evaluate("location.href") !== list) throw error;
      await delay(pollMs);
    }
  }
}
for (let round = 0; round < rounds; round++) {
  for (let index = 0; index < paths.length; index++) {
    const target = (index + round) % paths.length;
    const selector = 'a[href^="' + paths[target] + '?"]';
    if (condition === "immediate" || index === 0) orca("goto", "--url", list);
    else orca("back");
    orca("wait", waitSelector, selector);
    const scoresSettled = condition === "settled" ? await waitForScores() : undefined;
    evaluate(
      "document.querySelector(" +
        JSON.stringify(selector) +
        ").scrollIntoView({block:'nearest'}) ?? true",
    );
    evaluate(
      "(() => {" +
        [metricsReady, hasAlert, recordFeedback, recordState, recordResources, observeClick].join(
          "\n",
        ) +
        ";return observeClick(" +
        JSON.stringify(selector) +
        ")})()",
    );
    await clickRecord(selector);
    const deadline = Date.now() + timeoutMs;
    let sample;
    do {
      sample = evaluate("globalThis.teacherNavigationSample ?? {}");
      if (sample.done && (sample.error || sample.feedbackFrameMs !== undefined)) break;
      await delay(pollMs);
    } while (Date.now() < deadline);
    process.stdout.write(
      JSON.stringify({
        condition,
        scoresSettled,
        round: round + 1,
        record: target + 1,
        ...sample,
        timeout: !sample.done,
      }) + "\n",
    );
  }
}
