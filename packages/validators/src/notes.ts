import { noteBodyError } from "@lazuli/domain";
import { z } from "zod";

export const noteBodySchema = z.string().superRefine((body, context) => {
  const message = noteBodyError(body);
  if (message) context.addIssue({ code: "custom", message });
});
