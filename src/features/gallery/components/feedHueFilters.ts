import type { MessageKey } from "@/shared/model/i18n";

export type HueFilterKey =
  "all" | "red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "violet" | "magenta" | "mono";

export type HueFilter = {
  key: HueFilterKey;
  labelKey: MessageKey;
  shortLabelKey?: MessageKey;
  hueMin: number | null;
  hueMax: number | null;
  hueWrap?: boolean;
  monoOnly?: boolean;
  swatches: string[];
  rangeLabel: string;
};

export const HUE_FILTERS: HueFilter[] = [
  {
    key: "all",
    labelKey: "feed.hue.all",
    shortLabelKey: "feed.hue.allShort",
    hueMin: null,
    hueMax: null,
    swatches: ["#e86f5a", "#e5a952", "#5cd6a0", "#67d4e8", "#74a5f7", "#a78bfa"],
    rangeLabel: "H0-360",
  },
  {
    key: "cyan",
    labelKey: "feed.hue.cyan",
    hueMin: 171,
    hueMax: 205,
    swatches: ["#67d4e8"],
    rangeLabel: "H171-205",
  },
  {
    key: "blue",
    labelKey: "feed.hue.blue",
    hueMin: 206,
    hueMax: 255,
    swatches: ["#74a5f7"],
    rangeLabel: "H206-255",
  },
  {
    key: "green",
    labelKey: "feed.hue.green",
    hueMin: 90,
    hueMax: 170,
    swatches: ["#5cd6a0"],
    rangeLabel: "H90-170",
  },
  {
    key: "violet",
    labelKey: "feed.hue.violet",
    hueMin: 256,
    hueMax: 315,
    swatches: ["#a78bfa"],
    rangeLabel: "H256-315",
  },
  {
    key: "orange",
    labelKey: "feed.hue.orange",
    hueMin: 26,
    hueMax: 89,
    swatches: ["#e5a952"],
    rangeLabel: "H26-89",
  },
  {
    key: "red",
    labelKey: "feed.hue.red",
    hueMin: 316,
    hueMax: 25,
    hueWrap: true,
    swatches: ["#e86f5a"],
    rangeLabel: "H316-25",
  },
  {
    key: "mono",
    labelKey: "feed.hue.mono",
    hueMin: null,
    hueMax: null,
    monoOnly: true,
    swatches: ["#9aa3b2"],
    rangeLabel: "Achromatic",
  },
];
