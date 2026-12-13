import copyPt from "../../../i18n/pt";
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
              {copyPt.contractPreviewLabel}
            </DialogTitle>
            <DialogDescription>
              {copyPt.draftOf} {draft.issuedOn} {copyPt.forReview}
            </DialogDescription>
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
              {copyPt.back2}
            </Button>
            <Button loading={busy} onClick={() => void pdf.download(request, documentInput)}>
              <Download aria-hidden="true" />
              {busy ? copyPt.preparingPdf : copyPt.downloadPdf}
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
        {copyPt.theDetailsHaveChangedRefreshTheRecordAndCheck}
      </p>
    );
  if (state === "failed")
    return (
      <p role="alert" className="self-center text-sm text-destructive">
        {copyPt.couldNotDownloadThePdfTryAgain}
      </p>
    );
  if (state === "downloaded")
    return (
      <p role="status" className="self-center text-sm text-muted-foreground">
        {copyPt.downloadStarted}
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
        {draft.imageClause === "included" ? copyPt.clauseViIncluded : copyPt.clauseViOmitted}{" "}
        {copyPt.clauseViiRetainsItsNumber}
      </p>
      {draft.clauseReview.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-heading">
            {copyPt.reviewClausesBeforeSigning}
            {draft.clauseReview.length})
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
        {copyPt.cpf} {data.cpf}
        {data.rg && " · RG " + data.rg}
      </p>
      <p>
        {copyPt.dateOfBirth} {data.birthDate}
      </p>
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
        <PartySummary title={copyPt.student} data={draft.student} />
        {draft.contractingParty && (
          <PartySummary title={copyPt.contractingParty} data={draft.contractingParty} />
        )}
      </div>
      <div className="grid gap-2 rounded-md bg-muted p-3">
        <strong>
          {copyPt.class} {draft.classLabel}
          {draft.stages && " " + copyPt.stagesLabel + " " + draft.stages}
        </strong>
        <div className="grid gap-2 md:grid-cols-2">
          <div>
            <p>
              {copyPt.courseLabel} {draft.tuition?.total}
            </p>
            <p className="text-muted-foreground">
              {draft.tuition?.payment} {copyPt.firstDueDateLabel} {draft.firstTuitionDueDate}
            </p>
          </div>
          <div>
            <p>
              {copyPt.materialsLabel} {draft.material?.total}
            </p>
            <p className="text-muted-foreground">{draft.material?.payment}</p>
          </div>
        </div>
        <p>
          {copyPt.reEnrollmentLabel} {draft.enrollmentFee} {copyPt.bulletMonthly}{" "}
          {draft.nominalMonthly} {copyPt.withOnTimePaymentDiscount} {draft.onTimeMonthly}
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
        <Label htmlFor="draft-notes">{copyPt.contractNotes}</Label>
        <Textarea
          autoComplete="off"
          id="draft-notes"
          name="observations"
          placeholder={copyPt.agreementsSpecificToThisContract}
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
        {copyPt.includeClauseOnTheUseOfImageAndVoice}
      </label>
    </>
  );
}
