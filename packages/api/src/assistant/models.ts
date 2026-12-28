import type { StaffUser } from "../trpc/context.js";
import { chatModelOptions, type ChatModelOption } from "../chat/models.js";

const luna = "gpt-6-luna";
/** The models Lápis answers with, the usual one first. */
export const lapisModelIds = [luna, "gpt-6.1-terra"] as const;
export type LapisModelId = (typeof lapisModelIds)[number];
/** The model that answers when nobody chose. The school's settings must offer it to the staff. */
export const defaultLapisModel: LapisModelId = luna;
/** How long the model may think before each step. */
export const lapisEfforts = ["low", "medium", "high"] as const;
export type LapisEffort = (typeof lapisEfforts)[number];
/** What each model needs to answer well, measured with the question battery. */
const usualEfforts: Record<LapisModelId, LapisEffort> = {
  [luna]: "medium",
  "gpt-6.1-terra": "low",
};
export function usualEffort(model: string): LapisEffort {
  return lapisModelIds.includes(model as LapisModelId)
    ? usualEfforts[model as LapisModelId]
    : "low";
}
/** Conversations saved before the model was recorded were all answered by this one. */
export const unrecordedLapisModel: LapisModelId = luna;

/** Choosing the model or its effort is for the developer only, whatever the choice. */
export function mayChooseModel({ role }: Pick<StaffUser, "role">): boolean {
  return role === "SYSTEM_ADMIN";
}

/** The choices with their prices and usual efforts, in the order above. */
export function lapisModelOptions(): (ChatModelOption & { effort: LapisEffort })[] {
  const options = chatModelOptions();
  return lapisModelIds.flatMap((id) =>
    options
      .filter((option) => option.id === id)
      .map((option) => ({ ...option, effort: usualEffort(id) })),
  );
}
