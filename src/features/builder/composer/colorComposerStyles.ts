import layoutStyles from "../BuilderPanel.module.css";
import responsiveStyles from "../BuilderDockResponsive.module.css";
import styles from "./ColorComposer.module.css";

export const composerClass = (name: string) =>
  [styles[name], layoutStyles[name], responsiveStyles[name]].filter(Boolean).join(" ");

export const composerClasses = (...names: Array<string | false>) =>
  names
    .filter(Boolean)
    .map((name) => composerClass(name as string))
    .join(" ");
