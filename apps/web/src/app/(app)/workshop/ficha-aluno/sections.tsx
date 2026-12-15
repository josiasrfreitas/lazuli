import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import { type Scenario, type Section } from "./model";
import styles from "./ficha.module.css";

type StandInSection = Exclude<Section, "financeiro" | "pedagogico">;
type Card = { title: string; facts: [string, string][] };

const CARDS: Record<StandInSection, Card[]> = {
  "visao-geral": [
    {
      title: "Matrícula atual",
      facts: [
        ["Estágio", "Speed 1 · PPT"],
        ["Docente", "Rafael Mendes"],
        ["Horário", "Ter/Qui 19:00"],
      ],
    },
    {
      title: "Saúde do aluno",
      facts: [
        ["Score", "87 de 100"],
        ["Frequência", "88%"],
        ["Média", "76,8"],
      ],
    },
    { title: "Observações", facts: [["Última", "Prefere contato por WhatsApp"]] },
    { title: "Pendências", facts: [["Cadastro", "Sem comprovante de residência"]] },
  ],
  cadastro: [
    {
      title: "Dados pessoais",
      facts: [
        ["Nome completo", "Alice Correia Moura"],
        ["Nascimento", "14/03/1998"],
        ["Profissão", "Arquiteta"],
      ],
    },
    {
      title: "Contato",
      facts: [
        ["WhatsApp", "(82) 90000-0000"],
        ["E-mail", "alice@exemplo.com"],
        ["Cidade", "Maceió"],
      ],
    },
  ],
  planejamento: [
    {
      title: "Plano das próximas aulas",
      facts: [
        ["Ter 15/12", "Unit 7 · Travel plans"],
        ["Qui 17/12", "Unit 7 · Speaking"],
        ["Ter 05/01", "Review"],
      ],
    },
  ],
};

/** Sections the owner already likes; only their place in the rail matters here. */
export function StandIn({
  section,
  scenario,
}: {
  section: StandInSection;
  scenario: Scenario;
}): ReactElement {
  return (
    <div className={styles.cards}>
      {CARDS[section].map((card) => (
        <section key={card.title} className={styles.card}>
          <h2>{card.title}</h2>
          <dl className={styles.facts}>
            {card.facts.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>
                  {scenario === "carregando" ? <InlineSkeleton className="h-3 w-28" /> : value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {section === "cadastro" && scenario === "envio" && (
        <section className={styles.card} aria-busy="true">
          <h2>Documentos</h2>
          <p role="status" className="text-sm text-muted-foreground">
            Enviando comprovante-residencia.pdf. As outras seções voltam quando terminar.
          </p>
        </section>
      )}
    </div>
  );
}
