import type { DirectoryEntry } from "./pseudonyms.js";
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export function nameGroups(directory: DirectoryEntry[], token: (id: string) => string) {
  const values = new Map<string, Set<string>>();
  const literals = new Map<string, string>();
  const keys = new Map<string, string>();
  let previousRole: string | undefined;
  function observe(text: string) {
    const roles = new Set(
      [
        ...norm(text).matchAll(
          /\b(alun[oa]s|estudantes|professor(?:es|as)|docentes|pagador(?:es|as)|responsaveis|interessad[oa]s|fornecedores|colaborador(?:es|as))\b/g,
        ),
      ].map((m) => kindFor(m[1]!)),
    );
    if (roles.size) previousRole = roles.size === 1 ? [...roles][0] : undefined;
  }
  function kindFor(role: string) {
    return role.startsWith("prof") || role === "docentes"
      ? "PROFESSOR"
      : role.startsWith("pag")
        ? "PAGADOR"
        : role.startsWith("resp")
          ? "RESPONSAVEL"
          : role.startsWith("inter")
            ? "INTERESSADO"
            : role.startsWith("forn")
              ? "FORNECEDOR"
              : role.startsWith("colab")
                ? "COLABORADOR"
                : "ALUNO";
  }
  function group(literal: string, left: string, right: string) {
    const before = norm(left),
      after = norm(right);
    const groupCue =
      /\b(?:os|as|dos|das|todos|todas|quantos|quantas|quais|separe|liste|terminam em|acabam em|com sobrenome)$/.test(
        before,
      );
    const nameCue = /^(?:(?:em qualquer parte |no meio )?do nome|no nome|de sobrenome)\b/.test(
      after,
    );
    const roleCue =
      /\b(alun[oa]s|estudantes|professor(?:es|as)|docentes|pagador(?:es|as)|responsaveis|interessad[oa]s|fornecedores|colaborador(?:es|as))(?:(?: que)? (?:com|chamad[oa]s|tem|de nome))?$/.exec(
        before,
      );
    if (!groupCue && !nameCue && !roleCue) return;
    const role = roleCue?.[1];
    const kind = role ? kindFor(role) : previousRole;
    const suffix = /\b(?:terminam|acabam) em$/.test(before);
    const text = norm(literal);
    const matches = directory.filter((d) =>
      suffix ? norm(d.name).endsWith(text) : norm(d.name).includes(text),
    );
    if (!matches.length) return;
    const roles = new Set(matches.map((m) => m.kind));
    const field = kind ?? (roles.size === 1 ? matches[0]!.kind : undefined);
    const key = [field, suffix, text].join("/");
    const id = keys.get(key) ?? "GRUPO_" + String(keys.size + 1).padStart(3, "0");
    const members = new Set(
      matches.filter((m) => !field || m.kind === field).map((m) => token(m.id)),
    );
    literals.set(id, literal);
    keys.set(key, id);
    values.set(id, members);
    if (field) previousRole = field;
    return {
      id,
      note:
        id +
        " · " +
        members.size +
        " referências de " +
        (field?.toLowerCase() ?? "pessoas") +
        " antes dos filtros. Use " +
        (field?.toLowerCase() ?? "campo de pessoa") +
        "=" +
        id +
        " na lista nova. Para recortar uma lista anterior, use calcular steps filter com test eq e esse grupo no resultado anterior.",
    };
  }
  return {
    group,
    values,
    literals,
    observe,
    reset: () => {
      previousRole = undefined;
    },
  };
}
