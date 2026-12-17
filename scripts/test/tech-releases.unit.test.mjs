import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, URL } from "node:url";

import { formatAnnouncement, run } from "../google-chat/tech-releases/publish.mjs";

const SCRIPT = fileURLToPath(new URL("../google-chat/tech-releases/publish.mjs", import.meta.url));
const WEBHOOK = "https://chat.googleapis.com/v1/spaces/FAKE/messages?key=fake-key&token=fake-token";
const SECTION = `## Novidade

Encontre qualquer turma pelo nome

Antes: era preciso decorar o código da turma.

- A busca aceita o nome da turma.
- Turmas iguais mostram o semestre.

Onde encontrar: Turmas > Buscar
Vídeo: https://example.com/video_1`;
const MESSAGE = `*Encontre qualquer turma pelo nome*

*Antes:* era preciso decorar o código da turma.

- A busca aceita o nome da turma.
- Turmas iguais mostram o semestre.

*Onde encontrar:* Turmas > Buscar
Vídeo: https://example.com/video_1`;

const reply = (status, body) =>
  new globalThis.Response(body === undefined ? null : JSON.stringify(body), { status });

// Keeps comments between runs, like the real issue, and records what reaches Google Chat.
function createServices({ issue = {}, pull, comments = [], chat = () => reply(200, {}) } = {}) {
  const state = { comments: [...comments], posts: [], writes: 0 };
  const source = { author_association: "OWNER", body: SECTION, ...issue };

  function comment(method, { id, body }) {
    state.writes += 1;
    if (method === "POST") {
      state.comments.push({ id: 900, body, user: { login: "github-actions[bot]" } });
      return reply(201, { id: 900 });
    }
    const index = state.comments.findIndex((entry) => entry.id === id);
    if (method === "DELETE") state.comments.splice(index, 1);
    else state.comments[index].body = body;
    return method === "DELETE" ? reply(204) : reply(200, {});
  }

  async function request(address, { method, body }) {
    const url = new URL(address);
    const payload = body && JSON.parse(body);
    if (url.origin === "https://chat.googleapis.com") {
      state.posts.push(payload);
      return await chat(state);
    }
    if (method !== "GET") {
      return comment(method, { id: Number(url.pathname.split("/").at(-1)), body: payload?.body });
    }
    if (url.pathname.endsWith("/comments")) {
      const page = Number(url.searchParams.get("page"));
      return reply(200, state.comments.slice((page - 1) * 100, page * 100));
    }
    return url.pathname.includes("/pulls/") ? reply(200, pull) : reply(200, source);
  }
  return { request, state };
}

const environment = (overrides) => ({
  GITHUB_API_URL: "https://api.github.com",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "owner/repo",
  GITHUB_RUN_ID: "1",
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_TOKEN: "fake",
  MURAL_TECH_RELEASES_WEBHOOK: WEBHOOK,
  NUMERO: "12",
  PUBLICAR: "true",
  ...overrides,
});

describe("formatAnnouncement", () => {
  void it("keeps the approved words and stops at the next section", () => {
    const body = `Contexto\r\n\r\n${SECTION.replaceAll("\n", "\r\n")}\r\n\r\n## Testes\r\n\r\nok`;
    assert.equal(formatAnnouncement(body), MESSAGE);
  });

  void it("ignores hidden comments and fenced examples", () => {
    const hidden = `<!--\n## Novidade\n-->\n\`\`\`markdown\n${SECTION}\n\`\`\`\n`;
    assert.equal(formatAnnouncement(`${hidden}${SECTION}`), MESSAGE);
    assert.throws(() => formatAnnouncement(hidden), /não tem a seção/u);
  });

  void it("accepts a section without video", () => {
    const body = SECTION.replace(/\nVídeo:.*/u, "");
    assert.equal(formatAnnouncement(body), MESSAGE.replace(/\nVídeo:.*/u, ""));
  });

  void it("accepts a demo without the previous pain and leaves no extra space", () => {
    const body = SECTION.replace(/Antes:.*\n\n/u, "");
    assert.equal(formatAnnouncement(body), MESSAGE.replace(/\*Antes:.*\n\n/u, ""));
  });

  const invalid = [
    ["missing body", null, /não tem a seção/u],
    ["repeated section", `${SECTION}\n\n${SECTION}`, /mais de uma seção/u],
    ["missing title", SECTION.replace("Encontre qualquer turma pelo nome", ""), /título/u],
    ["empty pain", SECTION.replace(/Antes:.*/u, "Antes:"), /"Antes:"/u],
    ["two sentences", SECTION.replace("da turma.", "da turma. Era lento."), /uma frase só/u],
    ["no changes", SECTION.replaceAll(/^- .*/gmu, ""), /ao menos um item/u],
    ["four changes", SECTION.replace("- A", "- B\n- C\n- A"), /4 itens/u],
    ["missing location", SECTION.replace(/Onde encontrar:.*/u, ""), /"Onde encontrar:"/u],
    ["insecure video", SECTION.replace("https:", "http:"), /link https/u],
    ["extra line", `${SECTION}\nOutra linha`, /fora do formato/u],
    ["mention", SECTION.replace("A busca", "<users/all> A busca"), /texto simples/u],
    ["bold", SECTION.replace("A busca", "**A busca**"), /texto simples/u],
    ["oversized text", SECTION.replace("A busca", "é".repeat(2048)), /4096 bytes/u],
  ];
  for (const [name, body, expected] of invalid) {
    void it(`rejects ${name}`, () => {
      assert.throws(() => formatAnnouncement(body), expected);
    });
  }
});

describe("run", () => {
  void it("previews without a webhook, a post or a comment", async () => {
    const { request, state } = createServices();
    const env = environment({ MURAL_TECH_RELEASES_WEBHOOK: undefined, PUBLICAR: "false" });
    const summary = await run({ env, request });
    assert.ok(summary.includes(MESSAGE));
    assert.match(summary, /Nada foi enviado/u);
    assert.deepEqual([state.posts.length, state.writes], [0, 0]);
  });

  void it("publishes the exact text once, even when repeated", async () => {
    const { request, state } = createServices();
    await run({ env: environment(), request });
    const repeated = await run({ env: environment(), request });
    assert.deepEqual(state.posts, [{ text: MESSAGE }]);
    assert.match(state.comments[0].body, /Publicada/u);
    assert.match(repeated, /já foi publicada/u);
    assert.ok(!repeated.includes(MESSAGE));
  });

  void it("finds the record after the first page and ignores forged ones", async () => {
    const forged = { body: "<!-- tech-releases:publicada -->", user: { login: "someone" } };
    const record = { ...forged, user: { login: "github-actions[bot]" } };
    const comments = Array.from({ length: 100 }, () => forged);
    const published = createServices({ comments: [...comments, record] });
    await run({ env: environment(), request: published.request });
    assert.equal(published.state.posts.length, 0);

    const pending = createServices({ comments });
    await run({ env: environment(), request: pending.request });
    assert.equal(pending.state.posts.length, 1);
  });

  void it("records the attempt before sending and allows a retry after a refusal", async () => {
    let recorded = "";
    const { request, state } = createServices({
      chat: ({ comments }) => {
        recorded = comments[0].body;
        return reply(403, {});
      },
    });
    await assert.rejects(run({ env: environment(), request }), /HTTP 403.*Nada foi publicado/u);
    assert.match(recorded, /Enviando/u);
    assert.deepEqual(state.comments, []);
  });

  const unconfirmed = [
    ["a server error", () => reply(503, {})],
    ["a network error", () => Promise.reject(new Error(`failed ${WEBHOOK}`))],
  ];
  for (const [name, chat] of unconfirmed) {
    void it(`blocks a second post after ${name} without exposing the webhook`, async () => {
      const { request, state } = createServices({ chat });
      await assert.rejects(run({ env: environment(), request }), (error) => {
        assert.match(error.message, /Sem confirmação/u);
        assert.doesNotMatch(`${error.stack}${error.cause}`, /fake-token|fake-key/u);
        return true;
      });
      await assert.rejects(run({ env: environment(), request }), /não confirmou o envio/u);
      assert.equal(state.posts.length, 1);
    });
  }

  void it("accepts a pull request merged into main", async () => {
    const pull = { merged: true, base: { ref: "main" } };
    const { request, state } = createServices({ issue: { pull_request: {} }, pull });
    await run({ env: environment(), request });
    assert.equal(state.posts.length, 1);
  });

  const refused = [
    ["another branch", { env: { GITHUB_REF: "refs/heads/x" } }, /a partir de main/u],
    ["an invalid number", { env: { NUMERO: "12; id" } }, /só o número/u],
    ["an outside author", { issue: { author_association: "CONTRIBUTOR" } }, /autor/u],
    [
      "an open pull request",
      { issue: { pull_request: {} }, pull: { merged: false, base: { ref: "main" } } },
      /não foi mergeado/u,
    ],
    [
      "a pull request merged elsewhere",
      { issue: { pull_request: {} }, pull: { merged: true, base: { ref: "x" } } },
      /não foi mergeado/u,
    ],
    ["a missing secret", { env: { MURAL_TECH_RELEASES_WEBHOOK: "" } }, /não está cadastrado/u],
    [
      "another webhook host",
      { env: { MURAL_TECH_RELEASES_WEBHOOK: "https://example.com/?token=fake-token" } },
      /não é um webhook do Google Chat\.$/u,
    ],
  ];
  for (const [name, { env, ...services }, expected] of refused) {
    void it(`refuses ${name} before writing anything`, async () => {
      const { request, state } = createServices(services);
      await assert.rejects(run({ env: environment(env), request }), expected);
      assert.deepEqual([state.posts.length, state.writes], [0, 0]);
    });
  }
});

void it("reports a failure in the log and in the run summary", async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), "lazuli-tech-releases-"));
  context.after(() => rm(directory, { force: true, recursive: true }));
  const summary = path.join(directory, "summary.md");
  const result = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: environment({ GITHUB_STEP_SUMMARY: summary, NUMERO: "abc" }),
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "::error::Informe só o número da issue ou do PR.\n");
  assert.match(await readFile(summary, "utf8"), /Informe só o número/u);
});
