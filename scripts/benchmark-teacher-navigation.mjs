// ORCA_CLI_COMMAND=... node scripts/benchmark-teacher-navigation.mjs <authenticated-page-id> <rounds> [immediate|settled]
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const [page, count = "4", condition = "immediate"] = process.argv.slice(2);
const rounds = Number(count);
if (
  !page ||
  !Number.isInteger(rounds) ||
  rounds < 1 ||
  !process.env.ORCA_CLI_COMMAND ||
  !["immediate", "settled"].includes(condition)
) {
  throw new Error(
    "Set ORCA_CLI_COMMAND and supply an authenticated Orca page ID and positive round count.",
  );
}
const teacherLinks = 'a[href^="/professores/"]';
function orca(...args) {
  const command = spawnSync(process.env.ORCA_CLI_COMMAND, [...args, "--page", page, "--json"], {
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
function observeClick(selector) {
  delete window.teacherNavigationSample;
  document.querySelector(selector).addEventListener(
    "click",
    (event) => {
      const start = performance.now();
      const sample = (window.teacherNavigationSample = { trusted: event.isTrusted });
      const observer = new MutationObserver(() => {
        const elapsed = Math.round(performance.now() - start);
        const overview = document.querySelector('[data-section="visao-geral"]');
        if (overview) sample.overviewMs ??= elapsed;
        const skeleton = document.querySelector('[aria-label="Carregando docente"]');
        const status = [...document.querySelectorAll('[role="status"]')].some((element) =>
          element.textContent.includes("Abrindo ficha"),
        );
        if ((overview || skeleton || status) && sample.feedbackMs === undefined) {
          sample.feedbackMs = elapsed;
          requestAnimationFrame(() => {
            sample.feedbackFrameMs = Math.round(performance.now() - start);
          });
        }
        if (
          overview &&
          !skeleton &&
          document.querySelector('[aria-label="Editar cadastro"]:not(:disabled)')
        ) {
          sample.headerMs ??= elapsed;
        }
        if (
          overview?.querySelector('[role="alert"]') ||
          (!overview && document.querySelector('[role="alert"]')?.textContent.trim())
        ) {
          sample.error = true;
        }
        if (
          overview?.querySelector('[aria-busy="false"]') &&
          !overview.querySelector('[data-loading="true"]')
        ) {
          sample.metricsMs ??= elapsed;
        }
        if (sample.error || (sample.headerMs !== undefined && sample.metricsMs !== undefined)) {
          observer.disconnect();
          sample.done = true;
          const resources = performance
            .getEntriesByType("resource")
            .filter((r) => r.startTime >= start);
          const routes = resources.filter((r) => new URL(r.name).searchParams.has("_rsc"));
          sample.destinationRequests = routes
            .filter((r) => new URL(r.name).pathname === location.pathname)
            .map((r) => ({
              startMs: Math.round(r.startTime - start),
              firstByteMs: Math.round(r.responseStart - r.startTime),
              durationMs: Math.round(r.duration),
            }));
          sample.routeRequests = routes.length;
          sample.otherRouteRequests = routes.filter(
            (r) => new URL(r.name).pathname !== location.pathname,
          ).length;
          sample.reads = resources.flatMap((r) => {
            const procedure = new URL(r.name).pathname.split("/api/trpc/")[1];
            if (
              !procedure
                ?.split(",")
                .some((p) => ["teachers.profile", "teachers.byId", "teachers.metrics"].includes(p))
            )
              return [];
            return [
              {
                procedure,
                startMs: Math.round(r.startTime - start),
                firstByteMs: Math.round(r.responseStart - r.startTime),
                durationMs: Math.round(r.duration),
                bytes: r.encodedBodySize,
              },
            ];
          });
        }
      });
      observer.observe(document.body, {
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
  const received = performance
    .getEntriesByType("resource")
    .some(
      (r) => new URL(r.name).pathname.includes("teachers.listScores") && r.responseStatus === 200,
    );
  const cells = [...document.querySelectorAll("tbody td")];
  return received && cells.length > 0 && !cells.some((cell) => cell.textContent.trim() === "…");
}

const list = evaluate("location.origin") + "/professores";
orca("goto", "--url", list);
orca("wait", "--selector", teacherLinks);
const paths = evaluate(
  "Array.from(document.querySelectorAll(" +
    JSON.stringify(teacherLinks) +
    "), a => new URL(a.href).pathname)",
);
if (!paths.length || new Set(paths).size !== paths.length)
  throw new Error("Expected distinct teacher records on the visible page.");
for (let round = 0; round < rounds; round++) {
  for (let index = 0; index < paths.length; index++) {
    const target = (index + round) % paths.length;
    const selector = 'a[href^="' + paths[target] + '?"]';
    if (condition === "immediate" || index === 0) orca("goto", "--url", list);
    else orca("back");
    orca("wait", "--selector", selector);
    let scoresSettled;
    if (condition === "settled") {
      const deadline = Date.now() + 90_000;
      do {
        scoresSettled = evaluate("(" + listScoresReady.toString() + ")()");
        if (scoresSettled) break;
        await delay(400);
      } while (Date.now() < deadline);
    }
    evaluate(
      "document.querySelector(" +
        JSON.stringify(selector) +
        ").scrollIntoView({block:'nearest'}) ?? true",
    );
    evaluate("(" + observeClick.toString() + ")(" + JSON.stringify(selector) + ")");
    for (let attempt = 1; ; attempt++) {
      const snapshot = orca("snapshot", "--selector", selector, "--interactive");
      const ref = /ref=(e\d+)/u.exec(JSON.stringify(snapshot))?.[1];
      if (!ref) throw new Error("Teacher link missing from snapshot");
      try {
        orca("click", "--expect-url", list, "--element", "@" + ref);
        break;
      } catch (error) {
        // Only retry if the event was never dispatched and the list is still current.
        if (evaluate("Boolean(window.teacherNavigationSample)")) break;
        if (attempt >= 3 || evaluate("location.href") !== list) throw error;
        await delay(400);
      }
    }
    const deadline = Date.now() + 90_000;
    let sample;
    do {
      sample = evaluate("window.teacherNavigationSample ?? {}");
      if (sample.done && (sample.error || sample.feedbackFrameMs !== undefined)) break;
      await delay(400);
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
