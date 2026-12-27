import { z } from "zod";

/** Present only when another student has the same full name: what tells the two apart. */
export const namesakeSchema = z
  .object({ className: z.string().nullable(), responsible: z.string().nullable() })
  .strict();
export type Namesake = z.infer<typeof namesakeSchema>;
