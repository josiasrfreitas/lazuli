import type { RouterOutputs } from "@lazuli/api";

export type HomeGroup = RouterOutputs["dashboard"]["home"]["groups"][number];
export type HomeItem = HomeGroup["items"][number];
