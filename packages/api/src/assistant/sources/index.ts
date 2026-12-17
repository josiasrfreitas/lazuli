import { classes } from "./classes.js";
import { installments } from "./installments.js";
import { students } from "./students.js";
import { createRegistry } from "./registry.js";

export const sources = [installments, students, classes] as const;
export const readSource = createRegistry(sources);
