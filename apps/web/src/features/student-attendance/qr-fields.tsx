import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Field, Label, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { ONLINE_WINDOW_MINUTES } from "@lazuli/validators";
type Minutes = (typeof ONLINE_WINDOW_MINUTES)[number];
type Props = {
  minutes: Minutes;
  change: (value: Minutes) => void;
  active: boolean;
  format: "IN_PERSON" | "ONLINE";
  submit: () => void;
};
export function QrWindowForm({ minutes, change, active, format, submit }: Props): ReactElement {
  return (
    <form
      id="open-attendance-link"
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {format === "ONLINE" ? (
        <Field>
          <Label>{copyPt.receiveUploadsBy}</Label>
          <SegmentedControl
            value={String(minutes)}
            aria-label={copyPt.linkValidity}
            onValueChange={(value) => {
              const next = ONLINE_WINDOW_MINUTES.find((item) => String(item) === value);
              if (next !== undefined) change(next);
            }}
          >
            {ONLINE_WINDOW_MINUTES.map((value) => (
              <SegmentedControlItem key={value} value={String(value)}>
                {value} {copyPt.min}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </Field>
      ) : (
        <p className="text-sm font-medium">{copyPt.eachFaceFaceQrReceivesUploads5Minutes}</p>
      )}
      <p className="text-caption text-muted-foreground">
        {copyPt.receivingEndsAtTheVeryEndOfLesson}{" "}
        {active && copyPt.generatingAnotherLinkClosesPreviousOneAlreadyReceivedUploads}
      </p>
      {format === "IN_PERSON" && (
        <p className="text-caption text-muted-foreground">
          {copyPt.theStudentNeedsAllowLocationBeIntoManualAttendance}
        </p>
      )}
    </form>
  );
}
