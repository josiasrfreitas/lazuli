"use client";
import type { ReactElement } from "react";
import { BriefcaseBusiness, UserRound } from "lucide-react";
import layout from "~/features/students/profile/student-overview.module.css";
import facts from "~/features/students/profile/student-registration.module.css";
import type { Teacher } from "./model";

/** Stand-in: the real registration does not change in any direction. */
export function RegistrationStandIn({ teacher }: { teacher: Teacher }): ReactElement {
  const groups = [
    {
      title: "Dados pessoais",
      icon: UserRound,
      rows: [
        ["Nome completo", teacher.name],
        ["CPF", "Não informado"],
        ["Telefone", "Não informado"],
        ["E-mail", teacher.email],
      ],
    },
    {
      title: "Contratação",
      icon: BriefcaseBusiness,
      rows: [
        ["Tipo de vínculo", "Não informado"],
        ["Área", "Pedagógico"],
        ["Cargo", "Docente"],
        ["Papel de acesso", "Docente"],
      ],
    },
  ];
  return (
    <div className={layout.registration}>
      <section className={layout.registrationFacts} aria-label="Cadastro">
        {groups.map(({ title, icon: Icon, rows }) => (
          <section key={title} className={facts.section}>
            <h2 className={facts.sectionTitle}>
              <Icon aria-hidden="true" /> {title}
            </h2>
            <dl className={facts.facts}>
              {rows.map(([label, value]) => (
                <div key={label} className={facts.fact}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </section>
      <div className={layout.registrationDocuments}>
        <p className="m-auto text-center text-caption text-muted-foreground">
          Cadastro e documentos continuam como estão hoje.
        </p>
      </div>
    </div>
  );
}
