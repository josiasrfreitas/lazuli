import type { StaffUser } from "../trpc/context.js";
import { chatModelOptions, type ChatModelOption } from "../chat/models.js";

const luna = "gpt-6-luna";
/** The models Lápis answers with, best first. */
export const lapisModelIds = ["gpt-6.1-terra", luna] as const;
export type LapisModelId = (typeof lapisModelIds)[number];
/**
 * The model that answers when nobody chose: the best one the school offers in the chat settings.
 * Offering the better model is what accepts its price. Without any of them, staff are refused.
 */
export function schoolLapisModel(offered: readonly string[]): LapisModelId {
  return lapisModelIds.find((id) => offered.includes(id)) ?? luna;
}
/** Conversations saved before the model was recorded were all answered by this one. */
export const unrecordedLapisModel: LapisModelId = luna;

/** Choosing the model is for the developer only, whatever the model. */
export function mayChooseModel({ role }: Pick<StaffUser, "role">): boolean {
  return role === "SYSTEM_ADMIN";
}

/** The choices with their prices, in the order above. */
export function lapisModelOptions(): ChatModelOption[] {
  const options = chatModelOptions();
  return lapisModelIds.flatMap((id) => options.filter((option) => option.id === id));
}
