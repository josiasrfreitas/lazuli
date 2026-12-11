import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { Button, ToastProvider, toastManager } from "@lazuli/ui";

const meta = {
  title: "Components/Toast",
  component: ToastProvider,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Floating notification raised by `toastManager.add`. Pedra draws it on the raised surface with a large shadow and no outline; warning (triangle) and error (circle) differ by shape as well as hue. `ToastProvider` is mounted once by the app.",
      },
    },
  },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
} satisfies Meta<typeof ToastProvider>;

export default meta;

type Story = StoryObj<typeof meta>;

const SUCCESS_TITLE = "Matrícula confirmada";

function ToastTriggers(): ReactElement {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() =>
          toastManager.add({
            title: SUCCESS_TITLE,
            description: "Ana Beatriz entrou na turma REG 14:00 · 5.",
            type: "job-success",
          })
        }
        variant="secondary"
      >
        Sucesso
      </Button>
      <Button
        onClick={() => toastManager.add({ title: "Gerando boletos…", type: "job-running" })}
        variant="secondary"
      >
        Em andamento
      </Button>
      <Button
        onClick={() =>
          toastManager.add({ title: "Confira o vencimento antes de continuar.", type: "warning" })
        }
        variant="secondary"
      >
        Aviso
      </Button>
      <Button
        onClick={() =>
          toastManager.add({ title: "Não foi possível salvar o contrato.", type: "error" })
        }
        variant="secondary"
      >
        Erro
      </Button>
    </div>
  );
}

export const Types: Story = {
  args: { children: null },
  render: () => <ToastTriggers />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Sucesso" }));
    const screen = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(screen.getByText(SUCCESS_TITLE)).toBeVisible());
  },
};
