import type { ModelMessage } from "ai";
import type { ChatRun } from "./run.js";
import type { Writer } from "./tools.js";
import type { Reading } from "./evidence.js";
import { detailRows, type Directory } from "./person-reads.js";
import { Pseudonyms, type Vault } from "./pseudonyms.js";

export type Privacy = {
  vault?: Vault | undefined;
  shareTraffic: boolean;
  read: (run: ChatRun) => Promise<Directory>;
};

const paths = new Map([
  ["ALUNO", "/alunos/"],
  ["PROFESSOR", "/professores/"],
]);
function replaceCodes(text: string, directory: Directory) {
  for (const { internalCode } of directory.classes) {
    if (internalCode)
      text = text.replaceAll(
        new RegExp(internalCode.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "giu"),
        "turma informada",
      );
  }
  return text;
}
export async function prepareTurn(run: ChatRun, privacy: Privacy) {
  const directory = await privacy.read(run);
  const mask = new Pseudonyms({ ...privacy, today: run.today });
  const current = run.messages.at(-1)?.content;
  if (typeof current !== "string") throw new Error("Pergunta inválida");
  const result = mask.maskText(replaceCodes(current, directory), directory.people);
  if (result.choices) {
    const options = result.choices.map(({ name, kind }) => name + " (" + kind.toLowerCase() + ")");
    return {
      choice:
        "Qual pessoa você quer consultar? Informe o nome completo. " + options.join(" ou ") + ".",
    };
  }
  const question = result.text;
  const messages: ModelMessage[] = [];
  for (const message of run.messages.slice(0, -1)) {
    if (
      typeof message.content !== "string" ||
      (message.role !== "user" && message.role !== "assistant")
    )
      continue;
    const text = message.content;
    // Only the server's envelope may supply tokens on a later turn.
    if (privacy.vault) {
      if (
        Object.entries(privacy.vault).some(
          ([key, identity]) =>
            text.includes(key) &&
            (privacy.shareTraffic ||
              !directory.people.some(
                (person) => person.kind === identity.kind && person.id === identity.id,
              )),
        )
      )
        continue;
      messages.push({ role: message.role, content: text });
    } else {
      const masked = mask.maskText(replaceCodes(text, directory), directory.people);
      if (masked.text) messages.push({ role: message.role, content: masked.text });
    }
  }
  messages.push({ role: "user", content: question });
  return {
    messages,
    turn: {
      rows: (reading: Reading) =>
        privacy.shareTraffic ? undefined : detailRows(reading, mask, directory),
      snapshot: () => ({ question, vault: mask.snapshot() }),
      history: (text: string) =>
        mask.maskText(replaceCodes(text, directory), directory.people).text ?? "",
      async display(text: string, writer: Writer) {
        if (!text.includes("_")) return text;
        const fresh = await privacy.read(run);
        const links = new Map<string, string>();
        async function resolve(value: string) {
          const stream = mask.unmaskStream([value], async ({ kind, id }) => {
            const person = fresh.people.find((item) => item.kind === kind && item.id === id);
            if (!person) return null;
            const path = paths.get(kind);
            if (path) links.set(path + encodeURIComponent(id), person.name);
            return person.name;
          });
          let joined = "";
          for await (const part of stream) joined += part;
          return joined;
        }
        // Decode the answer before substituting. A quote in a name cannot create a block.
        let visible: string;
        if (text.trimStart().startsWith("{") && !text.trimStart().startsWith("{{")) {
          let body: { text?: string; blocks?: { text?: string }[] };
          try {
            body = JSON.parse(text) as typeof body;
          } catch {
            return "";
          }
          if (typeof body.text === "string") body.text = await resolve(body.text);
          if (Array.isArray(body.blocks))
            for (const block of body.blocks)
              if (typeof block?.text === "string") block.text = await resolve(block.text);
          visible = JSON.stringify(body);
        } else visible = await resolve(text);
        for (const [url, title] of links)
          writer.write({
            type: "source-url",
            sourceId: "person-" + String(links.size) + "-" + String([...links.keys()].indexOf(url)),
            url,
            title,
          });
        return visible;
      },
    },
  };
}
export type MaskedTurn = NonNullable<Awaited<ReturnType<typeof prepareTurn>>["turn"]>;
