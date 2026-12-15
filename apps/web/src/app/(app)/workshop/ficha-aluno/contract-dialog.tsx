"use client";
import { useEffect, useState, type ReactElement } from "react";
import { Check, Download, Printer, SlidersHorizontal, ChevronDown } from "lucide-react";
import {
  Button,
  Checkbox,
  Field,
  InlineSkeleton,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Textarea,
} from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatBRLFromCents as money } from "~/lib/format";
import { chargesFor, sum } from "./charges";
import {
  contractsFor,
  studentFor,
  suggestedSigner,
  type Contract,
  type Scenario,
  type Signer,
  type Student,
} from "./model";
import { RecordDialog } from "./record-dialog";
import styles from "./contract.module.css";

type FileKind = "pdf" | "docx" | "print";
type FileStatus = { kind: FileKind; state: "working" | "done" } | null;
const WORKING_MS = 1400;
const DONE: Record<FileKind, string> = {
  pdf: "PDF baixado.",
  docx: "Arquivo do Word baixado.",
  print: "Impressão aberta.",
};

/** Conditions on top, the file to sign below; no view selector and no second step. */
export function ContractDialog({
  open,
  scenario,
  finalFocus,
  onClose,
  onFinance,
}: {
  open: boolean;
  scenario: Scenario;
  finalFocus: (closeType: string) => HTMLElement | null;
  onClose: () => void;
  onFinance: () => void;
}): ReactElement {
  const student = studentFor(scenario);
  const contracts = contractsFor(scenario);
  const [chosen, setChosen] = useState("");
  const [file, setFile] = useState<FileStatus>(null);
  const [picked, setPicked] = useState<Signer | null>(null);
  const contract = contracts.find((item) => item.id === chosen) ?? contracts[0];
  const suggested = suggestedSigner({ ...student, payer: contract?.payer ?? student.payer });
  const signer = picked ?? suggested;
  const names: Record<Signer, string> = {
    student: student.fullName,
    guardian: student.guardian ?? "responsável",
    other: suggested === "other" && contract ? contract.payer : "outra pessoa",
  };
  const ready = contract !== undefined && scenario !== "carregando";
  useEffect(() => {
    if (file?.state !== "working") return;
    const timer = setTimeout(() => setFile({ ...file, state: "done" }), WORKING_MS);
    return () => clearTimeout(timer);
  }, [file]);
  return (
    <RecordDialog
      wide
      open={open}
      title="Contrato"
      description={student.fullName}
      finalFocus={finalFocus}
      onClose={() => {
        setFile(null);
        onClose();
      }}
      footer={
        ready && (
          <FileActions
            file={file}
            signer={names[signer]}
            onStart={(kind) => setFile({ kind, state: "working" })}
          />
        )
      }
    >
      {scenario === "carregando" && <ContractLoading />}
      {scenario !== "carregando" && !contract && <NoContract onFinance={onFinance} />}
      {ready && (
        <>
          {contracts.length > 1 && (
            <SegmentedControl
              size="sm"
              aria-label="Contrato"
              value={contract.id}
              onValueChange={(value) => {
                if (!value) return;
                setChosen(value);
                setPicked(null);
              }}
            >
              {contracts.map((item) => (
                <SegmentedControlItem key={item.id} value={item.id}>
                  {item.shortLabel}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          )}
          <Conditions key={contract.id} contract={contract} scenario={scenario} />
          <SignerSection
            key={`signer-${contract.id}`}
            {...{ student, contract, suggested, signer }}
            onSelect={setPicked}
          />
          <Adjustments />
        </>
      )}
    </RecordDialog>
  );
}

function Conditions({
  contract,
  scenario,
}: {
  contract: Contract;
  scenario: Scenario;
}): ReactElement {
  const total = contract.items.reduce((cents, item) => cents + item.amountCents, 0);
  const charges = chargesFor(scenario);
  const names = new Set(contract.items.map((item) => item.name));
  const rows = [
    ...charges.tuition.filter((row) => row.contractId === contract.id),
    ...charges.books.filter((group) => names.has(group.name)).flatMap((group) => group.rows),
  ];
  const paid = sum(rows, "paidAmountCents");
  return (
    <section className={`${styles.conditions} ${motion.fade}`} aria-label={contract.label}>
      <dl className={styles.terms}>
        {[
          ["Vigência", contract.period],
          ["Vencimento", contract.due],
          ["Pagador", contract.payer],
          ["Pontualidade", contract.punctuality],
        ].map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <ul className={styles.items}>
        {contract.items.map((item) => (
          <li key={item.name}>
            <span>{item.name}</span>
            <span>{item.terms}</span>
            <strong>{money(item.amountCents)}</strong>
          </li>
        ))}
        <li>
          <span>Total contratado</span>
          <span>
            {money(paid)} recebidos · {money(total - paid)} a receber
          </span>
          <strong>{money(total)}</strong>
        </li>
      </ul>
    </section>
  );
}

function SignerSection({
  student,
  contract,
  suggested,
  signer,
  onSelect,
}: {
  student: Student;
  contract: Contract;
  suggested: Signer;
  signer: Signer;
  onSelect: (signer: Signer) => void;
}): ReactElement {
  const reasons: Record<Signer, string> = {
    guardian: student.minor
      ? `${student.guardian}, porque o aluno é menor de idade.`
      : `${student.guardian}, responsável no cadastro.`,
    student: `${student.fullName}, que também é quem paga.`,
    other: `${contract.payer}, pagador deste contrato.`,
  };
  const missing = signer === "guardian" ? student.missing : [];
  return (
    <section className={styles.signer} aria-labelledby="signer-heading">
      <h3 id="signer-heading">Quem assina</h3>
      <SegmentedControl
        size="sm"
        wrap
        aria-labelledby="signer-heading"
        value={signer}
        onValueChange={(value) => {
          if (value === "student" || value === "guardian" || value === "other") onSelect(value);
        }}
      >
        <SegmentedControlItem value="student" disabled={student.minor}>
          Aluno
        </SegmentedControlItem>
        <SegmentedControlItem value="guardian" disabled={!student.guardian}>
          Responsável
        </SegmentedControlItem>
        <SegmentedControlItem value="other">Outra pessoa</SegmentedControlItem>
      </SegmentedControl>
      <p key={signer} className={motion.fade}>
        {signer === suggested ? reasons[signer] : "Escolhido por você."}
      </p>
      {missing.length > 0 && (
        <div className={`${styles.missing} ${motion.enter}`}>
          <p>Estes dados faltam no cadastro. Sem eles, o espaço sai em branco no arquivo.</p>
          {missing.map((label) => (
            <Field key={label}>
              <Label>{label}</Label>
              <Input size="sm" autoComplete="off" />
            </Field>
          ))}
        </div>
      )}
      {signer === "other" && suggested !== "other" && (
        <div className={`${styles.missing} ${motion.enter}`}>
          <Field>
            <Label>Nome completo</Label>
            <Input size="sm" autoComplete="off" />
          </Field>
          <Field>
            <Label>CPF</Label>
            <Input size="sm" autoComplete="off" inputMode="numeric" />
          </Field>
        </div>
      )}
    </section>
  );
}

function Adjustments(): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.adjust}>
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={open}
        aria-controls="contract-adjustments"
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" /> Ajustar o texto
        <ChevronDown aria-hidden="true" className={motion.chevron} />
      </Button>
      <div id="contract-adjustments" className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.adjustBody}>
            <label>
              <Checkbox /> Isentar a taxa de matrícula
            </label>
            <label>
              <Checkbox defaultChecked /> Incluir a cláusula de uso de imagem
            </label>
            <Field>
              <Label>Observações no contrato</Label>
              <Textarea rows={2} />
            </Field>
          </div>
        </div>
      </div>
    </section>
  );
}

function FileActions({
  file,
  signer,
  onStart,
}: {
  file: FileStatus;
  signer: string;
  onStart: (kind: FileKind) => void;
}): ReactElement {
  const working = file?.state === "working";
  return (
    <div className={styles.files}>
      <p role="status" key={file ? `${file.kind}-${file.state}` : "idle"} className={motion.fade}>
        {!file && `Assina: ${signer}`}
        {working && "Gerando o arquivo…"}
        {file?.state === "done" && (
          <>
            <Check aria-hidden="true" /> {DONE[file.kind]}
          </>
        )}
      </p>
      <Button variant="ghost" disabled={working} onClick={() => onStart("docx")}>
        Baixar em Word
      </Button>
      <Button variant="secondary" disabled={working} onClick={() => onStart("print")}>
        <Printer aria-hidden="true" /> Imprimir
      </Button>
      <Button disabled={working} onClick={() => onStart("pdf")}>
        <Download aria-hidden="true" /> Baixar PDF
      </Button>
    </div>
  );
}

function ContractLoading(): ReactElement {
  return (
    <div className="grid gap-3" aria-busy="true">
      <InlineSkeleton className="h-4 w-48" />
      <InlineSkeleton className="h-24 w-full" shape="block" />
      <InlineSkeleton className="h-16 w-full" shape="block" />
    </div>
  );
}

function NoContract({ onFinance }: { onFinance: () => void }): ReactElement {
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-sm text-muted-foreground">
        Este aluno não tem contrato vigente. O contrato é criado em Financeiro.
      </p>
      <Button size="sm" onClick={onFinance}>
        Ir para Financeiro
      </Button>
    </div>
  );
}
