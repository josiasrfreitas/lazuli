import type { Meta, StoryObj } from "@storybook/nextjs";
import { fn } from "storybook/test";
import { CatalogExportAction } from "../../../web/src/components/catalog-export-action";

const meta = {
  title: "Patterns/Catalog export",
  component: CatalogExportAction,
  parameters: { layout: "fullscreen" },
  args: { title: "Receita mensal", download: fn() },
} satisfies Meta<typeof CatalogExportAction>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Idle: Story = { args: { state: "idle" } };
export const Requesting: Story = { args: { state: "requesting" } };
export const Generating: Story = { args: { state: "generating" } };
export const Ready: Story = { args: { state: "ready" } };
export const Failed: Story = { args: { state: "failed" } };
export const Refused: Story = { args: { state: "refused" } };
export const TooManyRequests: Story = { args: { state: "too-many-requests" } };
