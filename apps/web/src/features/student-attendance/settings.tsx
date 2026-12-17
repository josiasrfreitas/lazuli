"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Button, InlineSkeleton, ToastAlert } from "@lazuli/ui";
import { AttendanceSettingsForm } from "./settings-fields";
import { trpc } from "~/lib/trpc";
import { useSettingsForm, type Settings } from "./settings-model";
import styles from "./settings.module.css";

export function AttendanceSettingsPage(): ReactElement {
  const query = trpc.studentAttendance.settings.useQuery(undefined, { retry: false });
  return (
    <section className={styles.section} aria-label={copyPt.schoolLocation}>
      <header className={styles.introduction}>
        <h2>{copyPt.schoolLocation}</h2>
        <p>{copyPt.newFaceToFaceLinksUseThisArea}</p>
      </header>
      {query.error && (
        <ToastAlert variant="destructive">
          {copyPt.couldNotLoadLocation}{" "}
          <Button type="button" variant="link" size="inline" onClick={() => void query.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </ToastAlert>
      )}
      {query.isPending && <LocationLoading />}
      {query.data !== undefined && <SettingsForm initial={query.data} />}
    </section>
  );
}
function SettingsForm({ initial }: { initial: Settings }): ReactElement {
  const model = useSettingsForm(initial);
  return <AttendanceSettingsForm model={model} />;
}
function LocationLoading(): ReactElement {
  return (
    <div
      className={styles.workspace}
      role="status"
      aria-label={copyPt.loadingSchoolLocation}
      aria-busy="true"
    >
      <div className={styles.controls} aria-hidden="true">
        <InlineSkeleton className="h-4 w-full" />
        <InlineSkeleton shape="block" className="h-8 w-full" />
        <InlineSkeleton className="h-4 w-32" />
        <InlineSkeleton shape="block" className="h-8 w-24" />
      </div>
      <div className={styles.mapLoading} aria-hidden="true">
        <InlineSkeleton shape="block" className="h-5 w-32" />
        <p>{copyPt.preparingAddressAndMapEllipsis}</p>
      </div>
      <div className={styles.footer} aria-hidden="true">
        <InlineSkeleton className="h-3 w-48" />
        <InlineSkeleton shape="block" className="h-8 w-32" />
      </div>
    </div>
  );
}
