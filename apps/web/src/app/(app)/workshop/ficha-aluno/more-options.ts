import {
  ClipboardList,
  FileBadge,
  FileText,
  FolderOpen,
  History,
  type LucideIcon,
} from "lucide-react";
import { contractsFor, type Scenario } from "./model";

export type MoreOption = {
  id: string;
  label: string;
  icon: LucideIcon;
  description: string;
  /** Short answers shown only by direction C; null while the summary loads. */
  facts: string[] | null;
};

function example(
  id: string,
  label: string,
  rest: { icon: LucideIcon; description: string },
): MoreOption {
  return { id, label, ...rest, facts: [rest.description] };
}
/** Hypothetical: only to stress growth. */
const FUTURE = [
  example("documentos", "Documentos", { icon: FolderOpen, description: "Anexos do cadastro" }),
  example("presenca", "Presenças", { icon: ClipboardList, description: "Chamadas por estágio" }),
  example("declaracoes", "Declarações", { icon: FileBadge, description: "Matrícula e frequência" }),
  example("registro", "Alterações", { icon: History, description: "Quem mudou o quê" }),
];

/** Contrato reads contracts-receivables endpoints: without that permission it is absent. */
export function moreOptions(scenario: Scenario, withFuture: boolean): MoreOption[] {
  const future = withFuture ? FUTURE : [];
  if (scenario === "sem-permissao") return future;
  const contracts = contractsFor(scenario);
  let description = "Condições e PDF para assinar";
  if (contracts.length === 0) description = "Sem contrato vigente";
  else if (contracts.length > 1) description = `${contracts.length} contratos vigentes`;
  return [
    {
      id: "contrato",
      label: "Contrato",
      icon: FileText,
      description,
      facts:
        scenario === "carregando"
          ? null
          : contracts.map((row) => `${row.label} · ${row.due.toLocaleLowerCase("pt-BR")}`),
    },
    ...future,
  ].map((option) =>
    option.facts?.length === 0 ? { ...option, facts: ["Sem contrato vigente"] } : option,
  );
}
