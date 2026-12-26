import type { ReactNode } from "react";
import { StatePanel, type StatePanelAction, type StatePanelTone } from "@/shared/ui";

type ProductStateTone = Extract<StatePanelTone, "loading" | "empty" | "error" | "info">;
type ProductStateAction = StatePanelAction;

export function ProductStatePanel({
  tone = "info",
  eyebrow,
  title,
  description,
  action,
  children,
}: {
  tone?: ProductStateTone;
  eyebrow: string;
  title: string;
  description?: string;
  action?: ProductStateAction;
  children?: ReactNode;
}) {
  return (
    <StatePanel
      tone={tone}
      eyebrow={eyebrow}
      title={title}
      description={description}
      action={action}
    >
      {children}
    </StatePanel>
  );
}
