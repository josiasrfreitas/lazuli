// Publishes the "## Novidade" section of an issue or pull request to the Tech Releases space.
// The webhook URL is a credential: errors from that request are never printed or rethrown.
import { appendFileSync } from "node:fs";
import { constants as http } from "node:http2";
import { pathToFileURL, URL } from "node:url";

import { getProcessEnvironment } from "../../config.mjs";

const MAXIMUM_BYTES = 4096;
const MAXIMUM_CHANGES = 3;
const COMMENTS_PER_PAGE = 100;
const REQUEST_TIMEOUT_MS = 30_000;
const TRUSTED_AUTHORS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const BOT_LOGIN = "github-actions[bot]";
const SENDING_MARKER = "<!-- tech-releases:enviando -->";
const PUBLISHED_MARKER = "<!-- tech-releases:publicada -->";
// Google answers these before creating a message, so another attempt cannot duplicate it.
const REJECTED_STATUSES = new Set([
  http.HTTP_STATUS_BAD_REQUEST,
  http.HTTP_STATUS_UNAUTHORIZED,
  http.HTTP_STATUS_FORBIDDEN,
  http.HTTP_STATUS_NOT_FOUND,
  http.HTTP_STATUS_TOO_MANY_REQUESTS,
]);
// GitHub and Google Chat render these differently, and "<" also opens Chat mentions.
const DIVERGENT_MARKUP = /[*<]|\]\(|__|~~|```/u;

export class PublicationError extends Error {}

function fail(message) {
  throw new PublicationError(message);
}

// Comments are invisible on GitHub and fenced examples are not the approved text.
function visibleLines(body) {
  const withoutComments = body.replaceAll("\r\n", "\n").replaceAll(/<!--[^]*?(?:-->|$)/gu, "");
  let fence = "";
  return withoutComments.split(/[\n\r]/u).map((line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1] ?? "";
    if (fence === "") {
      fence = marker;
      return marker === "" ? line.trim() : "```";
    }
    if (marker.startsWith(fence)) fence = "";
    return "```";
  });
}

function sectionLines(body) {
  const lines = visibleLines(body);
  const starts = lines.flatMap((line, index) => (/^## Novidade$/u.test(line) ? [index] : []));
  if (starts.length === 0) fail('A descrição não tem a seção "## Novidade".');
  if (starts.length > 1) fail('A descrição tem mais de uma seção "## Novidade".');
  const section = lines.slice(starts[0] + 1);
  const end = section.findIndex((line) => /^#{1,2} /u.test(line));
  return (end === -1 ? section : section.slice(0, end)).filter((line) => line !== "");
}

function labeled(line, label) {
  const text = line?.startsWith(`${label}:`) ? line.slice(label.length + 1).trim() : "";
  return text === "" ? fail(`Falta a linha "${label}:" com texto, na ordem do modelo.`) : text;
}

// Demos have no previous pain to describe.
function takeBefore(lines) {
  if (!lines[0]?.startsWith("Antes:")) return [];
  const before = labeled(lines.shift(), "Antes");
  if (/[!.?…]\s+\p{Lu}/u.test(before)) fail('"Antes:" precisa ter uma frase só.');
  return [`*Antes:* ${before}`, ""];
}

function takeChanges(lines) {
  const changes = [];
  while (lines[0]?.startsWith("- ")) changes.push(lines.shift());
  if (changes.length === 0) fail('Falta ao menos um item "- " com o que mudou.');
  if (changes.length > MAXIMUM_CHANGES) {
    fail(`A seção tem ${changes.length} itens; o limite é ${MAXIMUM_CHANGES}.`);
  }
  return changes;
}

function takeVideo(lines) {
  if (!lines[0]?.startsWith("Vídeo:")) return [];
  const link = labeled(lines.shift(), "Vídeo");
  if (!/^https:\/\/\S+$/u.test(link) || !URL.canParse(link)) {
    fail('A linha "Vídeo:" precisa ter só um link https.');
  }
  return [`Vídeo: ${link}`];
}

export function formatAnnouncement(body) {
  const lines = sectionLines(body ?? "");
  const divergent = lines.find((line) => DIVERGENT_MARKUP.test(line));
  if (divergent) {
    fail(`Use texto simples, sem negrito, <, link em Markdown ou bloco de código: ${divergent}`);
  }

  const title = lines.shift() ?? "";
  if (title === "" || /^(?:#|>|- |Antes:|Onde encontrar:|Vídeo:)/u.test(title)) {
    fail("A primeira linha da seção precisa ser o título, em texto simples.");
  }
  const before = takeBefore(lines);
  const changes = takeChanges(lines);
  const location = labeled(lines.shift(), "Onde encontrar");
  const video = takeVideo(lines);
  if (lines.length > 0) fail(`Linha fora do formato: ${lines[0]}`);

  const text = [
    `*${title}*`,
    "",
    ...before,
    ...changes,
    "",
    `*Onde encontrar:* ${location}`,
    ...video,
  ].join("\n");
  if (Buffer.byteLength(text) > MAXIMUM_BYTES) {
    fail(`O texto passa do limite de ${MAXIMUM_BYTES} bytes do Google Chat.`);
  }
  return text;
}

function createGitHub({ env, request }) {
  const base = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}`;
  return async function github(path, { method = "GET", body } = {}) {
    const response = await request(`${base}/${path}`, {
      method,
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) fail(`O GitHub respondeu ${response.status} em ${method} ${path}.`);
    return method === "DELETE" ? undefined : await response.json();
  };
}

async function readSource(github, number) {
  const issue = await github(`issues/${number}`);
  if (!TRUSTED_AUTHORS.has(issue.author_association)) {
    fail(`O autor de #${number} não é dono, membro ou colaborador do repositório.`);
  }
  if (issue.pull_request) {
    const pull = await github(`pulls/${number}`);
    if (!pull.merged || pull.base.ref !== "main") {
      fail(`O PR #${number} ainda não foi mergeado em main.`);
    }
  }
  return issue;
}

// Only the workflow's own comments count: anyone can comment on a public repository.
async function findRecord(github, { number, page = 1 }) {
  const query = `per_page=${COMMENTS_PER_PAGE}&page=${page}`;
  const comments = await github(`issues/${number}/comments?${query}`);
  const record = comments.find(
    ({ body, user }) =>
      user?.login === BOT_LOGIN &&
      (body.startsWith(SENDING_MARKER) || body.startsWith(PUBLISHED_MARKER)),
  );
  if (record || comments.length < COMMENTS_PER_PAGE) return record;
  return await findRecord(github, { number, page: page + 1 });
}

function readWebhook(value) {
  const webhook = value?.trim() ?? "";
  if (webhook === "") fail("O segredo MURAL_TECH_RELEASES_WEBHOOK não está cadastrado.");
  const url = URL.canParse(webhook) ? new URL(webhook) : undefined;
  if (url?.origin !== "https://chat.googleapis.com" || !url.searchParams.has("token")) {
    fail("O segredo MURAL_TECH_RELEASES_WEBHOOK não é um webhook do Google Chat.");
  }
  return webhook;
}

async function post({ request, webhook, text }) {
  try {
    const response = await request(webhook, {
      method: "POST",
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ text }),
    });
    return { ok: response.ok, status: response.status };
  } catch {
    // The original error can carry the webhook URL.
    return { ok: false, status: 0 };
  }
}

async function publish({ env, github, number, request, text }) {
  const webhook = readWebhook(env.MURAL_TECH_RELEASES_WEBHOOK);
  const run = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  // Recorded before sending: if the run dies midway, the next one stops instead of reposting.
  const record = await github(`issues/${number}/comments`, {
    method: "POST",
    body: { body: `${SENDING_MARKER}\nEnviando ao Tech Releases ([execução](${run})).` },
  });
  const comment = `issues/comments/${record.id}`;
  const { ok, status } = await post({ request, webhook, text });

  if (REJECTED_STATUSES.has(status)) {
    await github(comment, { method: "DELETE" });
    fail(`O Google Chat recusou a mensagem (HTTP ${status}). Nada foi publicado.`);
  }
  if (!ok) {
    fail(
      `Sem confirmação do Google Chat${status === 0 ? "" : ` (HTTP ${status})`}. Confira o espaço: ` +
        `se a mensagem não estiver lá, apague o comentário "Enviando" em #${number} e publique de novo.`,
    );
  }
  try {
    await github(comment, {
      method: "PATCH",
      body: { body: `${PUBLISHED_MARKER}\nPublicada no Tech Releases ([execução](${run})).` },
    });
  } catch {
    fail(`#${number} foi publicada, mas o comentário "Enviando" não foi atualizado. Não o apague.`);
  }
}

function summarize(heading, text) {
  return `### ${heading}\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n`;
}

export async function run({ env, request = globalThis.fetch }) {
  if (env.GITHUB_REF !== "refs/heads/main") fail("Execute este workflow a partir de main.");
  const number = env.NUMERO ?? "";
  if (!/^[1-9]\d{0,9}$/u.test(number)) fail("Informe só o número da issue ou do PR.");

  const github = createGitHub({ env, request });
  const issue = await readSource(github, number);
  const text = formatAnnouncement(issue.body);
  const record = await findRecord(github, { number });
  if (record?.body.startsWith(PUBLISHED_MARKER)) {
    // The description may have changed since, so its current text is not what was published.
    return `### #${number} já foi publicada. Nada foi enviado.\n`;
  }
  if (env.PUBLICAR !== "true") {
    return summarize(`Prévia de #${number}. Nada foi enviado.`, text);
  }
  if (record) {
    fail(
      `Uma execução anterior de #${number} não confirmou o envio. Confira o espaço: se a mensagem ` +
        'não estiver lá, apague o comentário "Enviando" e publique de novo.',
    );
  }
  await publish({ env, github, number, request, text });
  return summarize(`#${number} publicada no Tech Releases.`, text);
}

async function main() {
  const env = getProcessEnvironment();
  try {
    appendFileSync(env.GITHUB_STEP_SUMMARY, await run({ env }));
  } catch (error) {
    const message =
      error instanceof PublicationError ? error.message : "Falha inesperada ao falar com o GitHub.";
    process.stderr.write(`::error::${message.replaceAll("%", "%25")}\n`);
    appendFileSync(env.GITHUB_STEP_SUMMARY, summarize("Publicação não concluída", message));
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
