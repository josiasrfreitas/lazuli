"use client";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useEffect, useId, useRef, useState, type ReactElement, type RefObject } from "react";
import { Button, InlineSkeleton, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { DiscardRegistrationDialog } from "~/features/shared/discard-registration-dialog";
import { formatDateOnlyBR as date } from "~/lib/format";
import { useScrollToError } from "~/lib/scroll-to-error";
import { signedPlanWords } from "../../shared/signed-plan";
import { ContractConditions, type FinanceContract } from "./contract-conditions";
import { ContractFileActions } from "./contract-file-actions";
import type { ContractPlace } from "./contract-file-pending";
import { useContractFile, type Terms } from "./contract-file-model";
import { ContractSigning } from "./contract-signing";
import { ContractWording } from "./contract-wording";
import { visibleFinanceContracts } from "./finance-contracts";
import type { StudentFinanceState } from "./finance-logic";
import type { StudentProfile } from "./logic";
import { ProfileError } from "./profile-shared";
import {
  RecordDialog,
  RecordDialogBody,
  RecordDialogFooter,
  useArrivalFocus,
} from "./record-dialog";
import { contractReturnFocus } from "./student-rail";

const ANNUAL_CONTRACT_MONTHS = 12;
/** What an open contract holds that closing would lose or interrupt. */
type Work = { dirty: boolean; checking: boolean };
type Contents = {
  profile: StudentProfile | undefined;
  summary: StudentFinanceState["summary"];
  onFinance: () => void;
  /** Where the enrollment of a contract completes what its file lacks. */
  onPlace: (contractId: string, place: ContractPlace) => void;
  /** The one of an enrollment; without it, the ones in force. */
  contractId: string | null;
};

/** Opens from any section: the conditions on top, the file to sign below, with no second step. */
export function StudentContractDialog({
  open,
  onClose,
  ...contents
}: Contents & { open: boolean; onClose: () => void }): ReactElement {
  const work = useRef(new Map<string, Work>());
  /** What to do once out of here, held while someone decides about what was typed. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  function leave(next: () => void): void {
    const items = [...work.current.values()];
    if (items.some((item) => item.checking)) return;
    if (items.some((item) => item.dirty)) setLeaving(() => next);
    else next();
  }
  return (
    <RecordDialog
      wide
      open={open}
      title={copyPt.contract}
      description={contents.profile?.contact.fullName ?? <InlineSkeleton className="w-40" />}
      // Opened from an enrollment, the focus goes back to it.
      {...(!contents.contractId && { finalFocus: contractReturnFocus })}
      onClose={() => leave(onClose)}
    >
      <ContractContents
        {...contents}
        onPlace={(id, place) => leave(() => contents.onPlace(id, place))}
        work={work}
      />
      {leaving && (
        <DiscardRegistrationDialog
          onKeep={() => setLeaving(null)}
          onDiscard={() => {
            setLeaving(null);
            leaving();
          }}
          copy={{
            title: copyPt.leaveContractFile,
            description: copyPt.pendingFieldsAndDetailsSpecificToThisContractWill,
            consequence: copyPt.detailsAlreadySavedInTheRecordWillBeKept,
            discard: copyPt.discardAndExit,
            keep: copyPt.keepFilling,
          }}
        />
      )}
    </RecordDialog>
  );
}

type WorkRegistry = RefObject<Map<string, Work>>;

function NotThere({ loading }: { loading: boolean }): ReactElement {
  if (loading) return <ContractLoading />;
  return <p className="text-sm text-muted-foreground">{copyPt.contractNotFoundOrTerminated}</p>;
}

function ContractContents({
  profile,
  summary,
  onFinance,
  onPlace,
  contractId,
  work,
}: Contents & { work: WorkRegistry }): ReactElement {
  const [chosen, setChosen] = useState("");
  if (summary.isError)
    return (
      <RecordDialogBody>
        <ProfileError
          message={copyPt.couldNotLoadFinancialSummary}
          onRetry={() => void summary.refetch()}
          isRetrying={summary.isFetching}
        />
      </RecordDialogBody>
    );
  if (!summary.data || !profile)
    return (
      <RecordDialogBody>
        <ContractLoading />
      </RecordDialogBody>
    );
  const own = summary.data.contracts.find(({ id }) => id === contractId);
  // Another contract never stands in for the one asked for, whose file would be the wrong one.
  if (contractId && !own)
    return (
      <RecordDialogBody>
        <NotThere loading={summary.isFetching} />
      </RecordDialogBody>
    );
  const contracts = own ? [own] : visibleFinanceContracts(summary.data);
  const selected = contracts.find((item) => item.id === chosen) ?? contracts[0];
  if (!selected)
    return (
      <RecordDialogBody>
        <div className="grid justify-items-start gap-3">
          <p className="text-sm text-muted-foreground">{copyPt.noContractInForceCreateInFinance}</p>
          <Button size="sm" onClick={onFinance}>
            {copyPt.goToFinance}
          </Button>
        </div>
      </RecordDialogBody>
    );
  const choice =
    contracts.length > 1 ? (
      <ContractChoice contracts={contracts} value={selected.id} onChange={setChosen} />
    ) : null;
  // Every contract stays mounted, so switching between two never drops what was typed.
  return (
    <>
      {contracts.map((contract) => (
        <div key={contract.id} className={contract === selected ? "contents" : "hidden"}>
          {contract.draftTerms ? (
            <ContractPanel
              {...{ contract, profile, choice, work, onPlace }}
              terms={contract.draftTerms}
              today={summary.data.asOf}
            />
          ) : (
            <RecordDialogBody>
              {choice}
              <ContractConditions contract={contract} />
            </RecordDialogBody>
          )}
        </div>
      ))}
    </>
  );
}

function ContractPanel({
  contract,
  profile,
  terms,
  today,
  choice,
  work,
  onPlace,
}: Pick<Contents, "onPlace"> & {
  contract: FinanceContract;
  profile: StudentProfile;
  terms: Terms;
  today: string;
  choice: ReactElement | null;
  work: WorkRegistry;
}): ReactElement {
  const file = useContractFile({ profile, contract, terms, today });
  const fields = useScrollToError(file.revision);
  const headingId = useId();
  const { dirty, checking } = file;
  useArrivalFocus();
  useEffect(() => {
    const registry = work.current;
    registry.set(contract.id, { dirty, checking });
    return () => void registry.delete(contract.id);
  }, [work, contract.id, dirty, checking]);
  return (
    <>
      <RecordDialogBody>
        {choice}
        <div className={motion.fade}>
          <ContractConditions contract={contract} />
        </div>
        <div ref={fields}>
          <fieldset
            className="grid min-w-0 gap-6"
            disabled={checking || file.download.state === "pending"}
          >
            <ContractSigning {...{ file, contract, headingId }} />
            <ContractWording file={file} />
          </fieldset>
        </div>
      </RecordDialogBody>
      <RecordDialogFooter>
        {contract.signature?.date && contract.signature.signedPlan ? (
          <p className="text-caption text-muted-foreground" role="status">
            {contract.signature.signedPlan === "unknown"
              ? copyPt.ledgerFileIsToday
              : formatMessage(copyPt.ledgerDraftIsToday, date(contract.signature.date))}{" "}
            {signedPlanWords(contract.signature.signedPlan)}
          </p>
        ) : null}
        <ContractFileActions
          contract={contract}
          file={file}
          onPlace={(place) => onPlace(contract.id, place)}
        />
      </RecordDialogFooter>
    </>
  );
}

function ContractChoice({
  contracts,
  value,
  onChange,
}: {
  contracts: FinanceContract[];
  value: string;
  onChange: (id: string) => void;
}): ReactElement {
  return (
    <SegmentedControl
      size="sm"
      wrap
      aria-label={copyPt.contract}
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next);
      }}
    >
      {contracts.map((contract) => (
        <SegmentedControlItem key={contract.id} value={contract.id}>
          {contractLabel(contract)}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

const startMonth = new Intl.DateTimeFormat("pt-BR", {
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

function contractLabel({ durationMonths, startsOn }: FinanceContract): string {
  let name: string = copyPt.contract;
  if (durationMonths === ANNUAL_CONTRACT_MONTHS) name = copyPt.annualContract;
  else if (durationMonths)
    name = formatMessage(
      copyPt.formatContractFor,
      durationMonths,
      durationMonths === 1 ? copyPt.month2 : "meses",
    );
  return startsOn ? `${name} · ${startMonth.format(new Date(`${startsOn}T00:00:00Z`))}` : name;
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
