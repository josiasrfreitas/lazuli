import { useRef, type ReactElement } from "react";
import { Download } from "lucide-react";
import { previewStudentContract, type StudentContractPreviewInput } from "@lazuli/domain";
import {
  Button,
  Checkbox,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  Field,
  Label,
  Textarea,
} from "@lazuli/ui";
import { useContractPdf, type ContractPdfRequest } from "./contract-pdf-logic";

export type DocumentOptions = { observations: string; includeImageClause: boolean };
type PreviewProps = {
  input: StudentContractPreviewInput;
  request: ContractPdfRequest;
  setOptions: (options: DocumentOptions) => void;
  onClose: () => void;
};
const MAX_NOTES_LENGTH = 4000;

export function DraftPreview({ input, request, setOptions, onClose }: PreviewProps): ReactElement {
  const title = useRef<HTMLHeadingElement>(null);
  const pdf = useContractPdf();
  const busy = pdf.state === "pending";
  const { observations, includeImageClause } = request;
  const documentInput: StudentContractPreviewInput = {
    ...input,
    imageClause: includeImageClause ? "included" : "omitted",
    contractualObservations: observations,
  };
  const draft = previewStudentContract(documentInput);
  function change(options: DocumentOptions): void {
    pdf.reset();
    setOptions(options);
  }
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent initialFocus={title} data-contract-preview="">
          <DialogHeader>
            <DialogTitle ref={title} tabIndex={-1}>
              Prévia do contrato
            </DialogTitle>
            <DialogDescription>Rascunho de {draft.issuedOn} para conferência.</DialogDescription>
          </DialogHeader>
          <DialogBody className="mt-4">
            <div className="grid gap-4 text-sm wrap-anywhere">
              <DraftData draft={draft} />
              <PreviewOptions
                options={{ observations, includeImageClause }}
                busy={busy}
                change={change}
              />
              <ClauseReview draft={draft} />
            </div>
          </DialogBody>
          <DialogFooter>
            <DownloadStatus state={pdf.state} />
            <Button variant="secondary" onClick={onClose}>
              Voltar
            </Button>
            <Button loading={busy} onClick={() => void pdf.download(request, documentInput)}>
              <Download aria-hidden="true" />
              {busy ? "Preparando PDF…" : "Baixar PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function DownloadStatus({
  state,
}: {
  state: ReturnType<typeof useContractPdf>["state"];
}): ReactElement | null {
  if (state === "conflict")
    return (
      <p role="alert" className="self-center text-sm text-destructive">
        Os dados mudaram. Atualize a ficha e confira a prévia novamente.
      </p>
    );
  if (state === "failed")
    return (
      <p role="alert" className="self-center text-sm text-destructive">
        Não foi possível baixar o PDF. Tente novamente.
      </p>
    );
  if (state === "downloaded")
    return (
      <p role="status" className="self-center text-sm text-muted-foreground">
        Download iniciado.
      </p>
    );
  return null;
}

function ClauseReview({
  draft,
}: {
  draft: ReturnType<typeof previewStudentContract>;
}): ReactElement {
  return (
    <div className="grid gap-2 text-muted-foreground">
      <p>
        {draft.imageClause === "included" ? "Cláusula VI incluída." : "Cláusula VI omitida."} A
        cláusula VII mantém a numeração.
      </p>
      {draft.clauseReview.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-heading">
            Revisar cláusulas antes da assinatura ({draft.clauseReview.length})
          </summary>
          <ul className="mt-2">
            {draft.clauseReview.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
function PartySummary({
  title,
  data,
}: {
  title: string;
  data: StudentContractPreviewInput["student"] & { rg?: string | null };
}): ReactElement {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <p className="text-muted-foreground">{title}</p>
      <strong>{data.name}</strong>
      <p>
        CPF {data.cpf}
        {data.rg && " · RG " + data.rg}
      </p>
      <p>Nascimento {data.birthDate}</p>
      <p>{data.phone}</p>
      <p>{data.email}</p>
      <p>
        {data.address} · {data.cityState}
      </p>
    </div>
  );
}

function DraftData({ draft }: { draft: ReturnType<typeof previewStudentContract> }): ReactElement {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <PartySummary title="Aluno" data={draft.student} />
        {draft.contractingParty && (
          <PartySummary title="Contratante" data={draft.contractingParty} />
        )}
      </div>
      <div className="grid gap-2 rounded-md bg-muted p-3">
        <strong>
          Turma {draft.classLabel}
          {draft.stages && " · Estágios " + draft.stages}
        </strong>
        <div className="grid gap-2 md:grid-cols-2">
          <div>
            <p>Curso · {draft.tuition?.total}</p>
            <p className="text-muted-foreground">
              {draft.tuition?.payment} · 1º venc. {draft.firstTuitionDueDate}
            </p>
          </div>
          <div>
            <p>Material · {draft.material?.total}</p>
            <p className="text-muted-foreground">{draft.material?.payment}</p>
          </div>
        </div>
        <p>
          (Re)matrícula {draft.enrollmentFee} · Mensalidade {draft.nominalMonthly} · Com
          pontualidade {draft.onTimeMonthly}
        </p>
        {draft.materialConditions.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </>
  );
}
function PreviewOptions({
  options: { observations, includeImageClause },
  busy,
  change,
}: {
  options: DocumentOptions;
  busy: boolean;
  change: (value: DocumentOptions) => void;
}): ReactElement {
  return (
    <>
      <Field>
        <Label htmlFor="draft-notes">Observações contratuais</Label>
        <Textarea
          autoComplete="off"
          id="draft-notes"
          name="observations"
          placeholder="Acordos específicos para este contrato"
          value={observations}
          disabled={busy}
          maxLength={MAX_NOTES_LENGTH}
          onChange={(event) => change({ observations: event.target.value, includeImageClause })}
        />
      </Field>
      <label className="flex items-center gap-2">
        <Checkbox
          checked={includeImageClause}
          disabled={busy}
          onCheckedChange={(checked) => change({ observations, includeImageClause: checked })}
        />
        Incluir cláusula de uso de imagem e voz
      </label>
    </>
  );
}
