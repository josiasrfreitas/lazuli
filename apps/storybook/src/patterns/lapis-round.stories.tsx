import type { Meta, StoryObj } from "@storybook/nextjs";

import { RoundFile } from "../../../web/src/features/lapis-criativo/round";

/* Prototype: opens the file of a paid round and shows the answers of N0, N1 and N2 side by side. */

const meta = {
  title: "Prototypes/Lápis round",
  component: RoundFile,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof RoundFile>;
export default meta;

export const FromFile: StoryObj<typeof meta> = {};
