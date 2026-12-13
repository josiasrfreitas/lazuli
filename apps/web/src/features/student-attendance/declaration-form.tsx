"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { ArrowRight, CircleAlert, MapPin } from "lucide-react";
import { ToastAlert, Button } from "@lazuli/ui";
import { StudentNameField, StudentNameChoices } from "./student-fields";
import { StudentReceipt } from "./receipt";
import type { LinkInfo } from "./public-link";
import { useDeclaration, type DeclarationModel } from "./declaration-model";
import styles from "./student-frame.module.css";
export function DeclarationForm({ token, info }: { token: string; info: LinkInfo }): ReactElement {
  const model = useDeclaration(token, info);
  if (model.receipt) return <StudentReceipt receipt={model.receipt} />;
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (model.canSubmit) void model.send();
      }}
    >
      <DeclarationIdentity model={model} />
      <DeclarationAction model={model} />
      <aside className={styles.notice} aria-label={copyPt.attention}>
        <CircleAlert aria-hidden />
        <p>{copyPt.confirmOnlyOwnNameBrowserCanWillReviewAttendance}</p>
      </aside>
    </form>
  );
}
function DeclarationIdentity({ model }: { model: DeclarationModel }): ReactElement {
  return (
    <>
      <StudentNameField
        name={model.name}
        change={model.change}
        error={null}
        disabled={model.pending}
        hint={copyPt.enterAtLeastThreeLettersSearchIsAutomatic}
      />
      {model.searching && (
        <p role="status" className="text-sm text-muted-foreground">
          {copyPt.lookingForYourName}
        </p>
      )}
      {model.result?.matches && (
        <StudentNameChoices
          matches={model.result.matches}
          selected={model.selected}
          select={model.setSelected}
          disabled={model.pending}
        />
      )}
      {model.result?.error && (
        <ToastAlert variant="destructive">
          {model.result.error}
          <Button type="button" variant="ghost" onClick={model.retry}>
            {copyPt.tryAgain2}
          </Button>
        </ToastAlert>
      )}
    </>
  );
}
function DeclarationAction({ model }: { model: DeclarationModel }): ReactElement {
  let label = copyPt.sendMyAttendance;
  if (model.locating) label = "Obtendo localização…";
  else if (model.sending) label = "Enviando…";
  return (
    <>
      {model.selected && model.format === "IN_PERSON" && (
        <p className={styles.notice}>
          <MapPin aria-hidden />
          <span>{copyPt.whenYouConfirmAllowLocationCheckYouSchool}</span>
        </p>
      )}
      {model.error && <ToastAlert variant="destructive">{model.error}</ToastAlert>}
      <Button size="lg" type="submit" className="w-full" disabled={!model.canSubmit}>
        {label}
        <ArrowRight aria-hidden />
      </Button>
    </>
  );
}
