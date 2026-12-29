export type ViewColumnIntent = "one" | "beside";

export const resolvePanelColumnIntent = ({
  hasActiveTextEditor,
}: {
  hasActiveTextEditor: boolean;
}): ViewColumnIntent => (hasActiveTextEditor ? "beside" : "one");
