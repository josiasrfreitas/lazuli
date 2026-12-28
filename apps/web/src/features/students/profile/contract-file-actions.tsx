import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { Check, Download, Printer } from "lucide-react";
import { Button } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { DownloadKind } from "./contract-download-logic";
import type { FinanceContract } from "./contract-conditions";
import type { ContractFile } from "./contract-file-model";
import { ContractFilePending, type ContractPlace } from "./contract-file-pending";
import styles from "./contract-file.module.css";

const DONE: Record<DownloadKind, string> = {
  pdf: copyPt.contractPdfDownloaded,
  docx: copyPt.contractWordDownloaded,
  print: copyPt.contractPrintOpened,
};

export function ContractFileActions({
  file,
  contract,
  onPlace,
}: {
  file: ContractFile;
  contract: FinanceContract;
  onPlace: (place: ContractPlace) => void;
}): ReactElement {
  const { kind, state } = file.download;
  const working = file.checking || state === "pending";
  function start(next: DownloadKind): () => void {
    return () => void file.generate(next);
  }
  return (
    <div className={styles.files}>
      {!file.persistence.error && file.issues.length > 0 ? (
        <ContractFilePending contract={contract} issues={file.issues} onPlace={onPlace} />
      ) : (
        <FileStatus file={file} working={working} />
      )}
      <Button
        variant="ghost"
        disabled={working}
        loading={state === "pending" && kind === "docx"}
        onClick={start("docx")}
      >
        {copyPt.downloadContractInWord}
      </Button>
      <Button
        variant="secondary"
        disabled={working}
        loading={state === "pending" && kind === "print"}
        onClick={start("print")}
      >
        <Printer aria-hidden="true" /> {copyPt.printContract}
      </Button>
      <Button
        disabled={working}
        loading={state === "pending" && kind === "pdf"}
        onClick={start("pdf")}
      >
        <Download aria-hidden="true" /> {copyPt.downloadPdf}
      </Button>
    </div>
  );
}

/** One line that says what stopped the file, or where it is. */
function FileStatus({ file, working }: { file: ContractFile; working: boolean }): ReactElement {
  const { kind, state } = file.download;
  const problem = fileProblem(file);
  if (problem)
    return (
      <p role="alert" key={problem} className={motion.fade}>
        {problem}
      </p>
    );
  if (working)
    return (
      <p role="status" key="working" className={motion.fade}>
        {copyPt.generatingContractFile}
      </p>
    );
  return (
    <p role="status" key={`${kind}-${state}`} className={motion.fade}>
      {state === "downloaded" && (
        <>
          <Check aria-hidden="true" /> {DONE[kind]}
        </>
      )}
      {state !== "downloaded" && file.persistence.saving && copyPt.savingToTheRecord}
    </p>
  );
}

function fileProblem({ persistence, download }: ContractFile): string | null {
  if (persistence.error) return persistence.error;
  if (download.state === "conflict") return copyPt.contractFileConflict;
  return download.state === "failed" ? copyPt.contractFileFailed : null;
}
