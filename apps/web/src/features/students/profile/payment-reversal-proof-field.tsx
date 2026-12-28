"use client";
import type { ReactElement } from "react";
import { Paperclip } from "lucide-react";
import { MAX_PAYMENT_PROOF_BYTES, PAYMENT_PROOF_ACCEPT } from "@lazuli/validators";
import { Button, FileUpload } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";

/** The file that shows the money went back. */
export function RefundProofField({
  proof,
  locked,
  uploading,
  setProof,
  setError,
}: {
  proof: File | undefined;
  locked: boolean;
  uploading: boolean;
  setProof: (proof: File | undefined) => void;
  setError: (error: string) => void;
}): ReactElement {
  return (
    <div className="min-w-0">
      <FileUpload
        compact
        value={proof ? [proof] : []}
        onValueChange={(files) => setProof(files[0])}
        onValidationError={setError}
        accept={PAYMENT_PROOF_ACCEPT}
        acceptLabel="PDF, JPG ou PNG"
        maxSize={MAX_PAYMENT_PROOF_BYTES}
        disabled={locked}
        status={uploading ? "uploading" : "idle"}
        renderTrigger={(picker) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={picker.disabled}
            onClick={picker.open}
          >
            <Paperclip aria-hidden="true" /> {copyPt.attachProofOptional}
          </Button>
        )}
      />
    </div>
  );
}
