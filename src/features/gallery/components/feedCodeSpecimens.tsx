import type { ReactNode } from "react";
import type { recipeToPalette } from "@/shared/domain/themeRecipe";
import { PreviewToken } from "@/shared/ui";
import type { FeedItem, FeedSpecimenKey } from "@/features/gallery/feedSamples";

type FeedPalette = ReturnType<typeof recipeToPalette>;

type CodeSpecimen = {
  key: FeedSpecimenKey;
  fileName: string;
  render: (p: FeedPalette) => ReactNode;
};

const CODE_SPECIMENS: readonly CodeSpecimen[] = [
  {
    key: "ts",
    fileName: "rateLimiter.ts",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"// sliding-window quota check"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>export</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>function</PreviewToken>{" "}
        <PreviewToken color={p.function}>allow</PreviewToken>(
        <PreviewToken color={p.variable}>ip</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.type}>string</PreviewToken>) {"{\n"}
        {"  "}
        <PreviewToken color={p.keyword}>const</PreviewToken>{" "}
        <PreviewToken color={p.variable}>limit</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.number}>120</PreviewToken>;{"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>const</PreviewToken>{" "}
        <PreviewToken color={p.variable}>key</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.string}>{"`ip:${ip}`"}</PreviewToken>;{"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>const</PreviewToken>{" "}
        <PreviewToken color={p.variable}>hits</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.function}>countWindow</PreviewToken>(
        <PreviewToken color={p.variable}>key</PreviewToken>,{" "}
        <PreviewToken color={p.number}>60_000</PreviewToken>);{"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>return</PreviewToken>{" "}
        <PreviewToken color={p.variable}>hits</PreviewToken>{" "}
        <PreviewToken color={p.operator}>&lt;</PreviewToken>{" "}
        <PreviewToken color={p.variable}>limit</PreviewToken>;{"\n"}
        {"}"}
      </>
    ),
  },
  {
    key: "rs",
    fileName: "vec2.rs",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"// unit-length 2D vector"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>pub struct</PreviewToken>{" "}
        <PreviewToken color={p.type}>Vec2</PreviewToken> {"{ "}
        <PreviewToken color={p.keyword}>pub</PreviewToken>{" "}
        <PreviewToken color={p.property}>x</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.type}>f32</PreviewToken>,{" "}
        <PreviewToken color={p.keyword}>pub</PreviewToken>{" "}
        <PreviewToken color={p.property}>y</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.type}>f32</PreviewToken> {"}\n\n"}
        <PreviewToken color={p.keyword}>impl</PreviewToken>{" "}
        <PreviewToken color={p.type}>Vec2</PreviewToken> {"{\n"}
        {"  "}
        <PreviewToken color={p.keyword}>pub fn</PreviewToken>{" "}
        <PreviewToken color={p.function}>normalize</PreviewToken>(
        <PreviewToken color={p.variable}>self</PreviewToken>){" "}
        <PreviewToken color={p.operator}>-&gt;</PreviewToken>{" "}
        <PreviewToken color={p.type}>Self</PreviewToken> {"{\n"}
        {"    "}
        <PreviewToken color={p.keyword}>let</PreviewToken>{" "}
        <PreviewToken color={p.variable}>n</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.variable}>self</PreviewToken>.
        <PreviewToken color={p.property}>x</PreviewToken>.
        <PreviewToken color={p.function}>hypot</PreviewToken>(
        <PreviewToken color={p.variable}>self</PreviewToken>.
        <PreviewToken color={p.property}>y</PreviewToken>);{"\n"}
        {"    "}
        <PreviewToken color={p.type}>Self</PreviewToken> {"{ "}
        <PreviewToken color={p.property}>x</PreviewToken>:{" "}
        <PreviewToken color={p.variable}>self</PreviewToken>.
        <PreviewToken color={p.property}>x</PreviewToken> /{" "}
        <PreviewToken color={p.variable}>n</PreviewToken>,{" "}
        <PreviewToken color={p.property}>y</PreviewToken>:{" "}
        <PreviewToken color={p.variable}>self</PreviewToken>.
        <PreviewToken color={p.property}>y</PreviewToken> /{" "}
        <PreviewToken color={p.variable}>n</PreviewToken> {"}\n"}
        {"  }\n}"}
      </>
    ),
  },
  {
    key: "py",
    fileName: "worker.py",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"# exponential backoff task runner"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>async def</PreviewToken>{" "}
        <PreviewToken color={p.function}>run_job</PreviewToken>(
        <PreviewToken color={p.variable}>job</PreviewToken>:{" "}
        <PreviewToken color={p.type}>Job</PreviewToken>,{" "}
        <PreviewToken color={p.variable}>retries</PreviewToken>=
        <PreviewToken color={p.number}>3</PreviewToken>):{"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>for</PreviewToken>{" "}
        <PreviewToken color={p.variable}>attempt</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>in</PreviewToken>{" "}
        <PreviewToken color={p.function}>range</PreviewToken>(
        <PreviewToken color={p.variable}>retries</PreviewToken>):{"\n"}
        {"    "}
        <PreviewToken color={p.keyword}>if await</PreviewToken>{" "}
        <PreviewToken color={p.function}>dispatch</PreviewToken>(
        <PreviewToken color={p.variable}>job</PreviewToken>):{"\n"}
        {"      "}
        <PreviewToken color={p.keyword}>return</PreviewToken>{" "}
        <PreviewToken color={p.string}>&quot;completed&quot;</PreviewToken>
        {"\n"}
        {"    "}
        <PreviewToken color={p.keyword}>await</PreviewToken>{" "}
        <PreviewToken color={p.variable}>asyncio</PreviewToken>.
        <PreviewToken color={p.function}>sleep</PreviewToken>(
        <PreviewToken color={p.number}>2</PreviewToken>{" "}
        <PreviewToken color={p.operator}>**</PreviewToken>{" "}
        <PreviewToken color={p.variable}>attempt</PreviewToken>){"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>return</PreviewToken>{" "}
        <PreviewToken color={p.string}>&quot;failed&quot;</PreviewToken>
      </>
    ),
  },
  {
    key: "css",
    fileName: "layout.css",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"/* responsive editorial grid */"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.function}>.gallery-grid</PreviewToken> {"{\n"}
        {"  "}
        <PreviewToken color={p.property}>display</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>grid</PreviewToken>;{"\n"}
        {"  "}
        <PreviewToken color={p.property}>grid-template-columns</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.function}>repeat</PreviewToken>(
        <PreviewToken color={p.number}>3</PreviewToken>,{" "}
        <PreviewToken color={p.number}>1fr</PreviewToken>);{"\n"}
        {"  "}
        <PreviewToken color={p.property}>gap</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.number}>24px</PreviewToken>;{"\n"}
        {"  "}
        <PreviewToken color={p.property}>padding-inline</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.number}>16px</PreviewToken>;{"\n"}
        {"}"}
      </>
    ),
  },
  {
    key: "tsx",
    fileName: "useDebounce.tsx",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"// debounced search value hook"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>function</PreviewToken>{" "}
        <PreviewToken color={p.function}>useDebounce</PreviewToken>
        &lt;<PreviewToken color={p.type}>T</PreviewToken>&gt;(
        <PreviewToken color={p.variable}>v</PreviewToken>:{" "}
        <PreviewToken color={p.type}>T</PreviewToken>,{" "}
        <PreviewToken color={p.variable}>ms</PreviewToken> ={" "}
        <PreviewToken color={p.number}>180</PreviewToken>) {"{\n"}
        {"  "}
        <PreviewToken color={p.keyword}>const</PreviewToken> [
        <PreviewToken color={p.variable}>next</PreviewToken>,{" "}
        <PreviewToken color={p.function}>setNext</PreviewToken>] ={" "}
        <PreviewToken color={p.function}>useState</PreviewToken>(
        <PreviewToken color={p.variable}>v</PreviewToken>);{"\n"}
        {"  "}
        <PreviewToken color={p.function}>useEffect</PreviewToken>((){" "}
        <PreviewToken color={p.operator}>=&gt;</PreviewToken> {"{\n"}
        {"    "}
        <PreviewToken color={p.keyword}>const</PreviewToken>{" "}
        <PreviewToken color={p.variable}>id</PreviewToken> ={" "}
        <PreviewToken color={p.function}>setTimeout</PreviewToken>(() =&gt;{" "}
        <PreviewToken color={p.function}>setNext</PreviewToken>(
        <PreviewToken color={p.variable}>v</PreviewToken>),{" "}
        <PreviewToken color={p.variable}>ms</PreviewToken>);{"\n"}
        {"    "}
        <PreviewToken color={p.keyword}>return</PreviewToken> () =&gt;{" "}
        <PreviewToken color={p.function}>clearTimeout</PreviewToken>(
        <PreviewToken color={p.variable}>id</PreviewToken>);{"\n"}
        {"  }"}, [<PreviewToken color={p.variable}>v</PreviewToken>,{" "}
        <PreviewToken color={p.variable}>ms</PreviewToken>]);{"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>return</PreviewToken>{" "}
        <PreviewToken color={p.variable}>next</PreviewToken>;{"\n}"}
      </>
    ),
  },
  {
    key: "go",
    fileName: "router.go",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"// health endpoint middleware"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>func</PreviewToken>{" "}
        <PreviewToken color={p.function}>Health</PreviewToken>(
        <PreviewToken color={p.variable}>w</PreviewToken>{" "}
        <PreviewToken color={p.type}>ResponseWriter</PreviewToken>,{" "}
        <PreviewToken color={p.variable}>r</PreviewToken>{" "}
        <PreviewToken color={p.operator}>*</PreviewToken>
        <PreviewToken color={p.type}>Request</PreviewToken>) {"{\n"}
        {"  "}
        <PreviewToken color={p.variable}>w</PreviewToken>.
        <PreviewToken color={p.function}>WriteHeader</PreviewToken>(
        <PreviewToken color={p.number}>200</PreviewToken>){"\n"}
        {"  "}
        <PreviewToken color={p.variable}>w</PreviewToken>.
        <PreviewToken color={p.function}>Write</PreviewToken>([]
        <PreviewToken color={p.type}>byte</PreviewToken>(
        <PreviewToken color={p.string}>{'`{"ok":true}`'}</PreviewToken>)){"\n"}
        {"}"}
      </>
    ),
  },
  {
    key: "sql",
    fileName: "schema.sql",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"-- indexed recipe lookup table"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>CREATE TABLE</PreviewToken>{" "}
        <PreviewToken color={p.type}>themes</PreviewToken> {"(\n"}
        {"  "}
        <PreviewToken color={p.property}>id</PreviewToken>{" "}
        <PreviewToken color={p.type}>uuid</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>PRIMARY KEY</PreviewToken>,{"\n"}
        {"  "}
        <PreviewToken color={p.property}>slug</PreviewToken>{" "}
        <PreviewToken color={p.type}>text</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>UNIQUE NOT NULL</PreviewToken>,{"\n"}
        {"  "}
        <PreviewToken color={p.property}>hue</PreviewToken>{" "}
        <PreviewToken color={p.type}>int</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>CHECK</PreviewToken> (
        <PreviewToken color={p.variable}>hue</PreviewToken>{" "}
        <PreviewToken color={p.operator}>&lt;=</PreviewToken>{" "}
        <PreviewToken color={p.number}>360</PreviewToken>),{"\n"}
        {"  "}
        <PreviewToken color={p.property}>likes</PreviewToken>{" "}
        <PreviewToken color={p.type}>int</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>DEFAULT</PreviewToken>{" "}
        <PreviewToken color={p.number}>0</PreviewToken>
        {"\n"}
        {");"}
      </>
    ),
  },
  {
    key: "toml",
    fileName: "config.toml",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"# compiler & palette defaults"}</PreviewToken>
        {"\n"}[<PreviewToken color={p.type}>theme</PreviewToken>]{"\n"}
        <PreviewToken color={p.property}>appearance</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.string}>&quot;dark&quot;</PreviewToken>
        {"\n"}
        <PreviewToken color={p.property}>contrast_aa</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.number}>4.5</PreviewToken>
        {"\n"}
        <PreviewToken color={p.property}>ligatures</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>true</PreviewToken>
        {"\n\n"}[<PreviewToken color={p.type}>export</PreviewToken>]{"\n"}
        <PreviewToken color={p.property}>targets</PreviewToken>{" "}
        <PreviewToken color={p.operator}>=</PreviewToken> [
        <PreviewToken color={p.string}>&quot;vscode&quot;</PreviewToken>,{" "}
        <PreviewToken color={p.string}>&quot;ghostty&quot;</PreviewToken>]
      </>
    ),
  },
  {
    key: "sh",
    fileName: "deploy.sh",
    render: (p) => (
      <>
        <PreviewToken color={p.comment}>{"#!/usr/bin/env bash"}</PreviewToken>
        {"\n"}
        <PreviewToken color={p.keyword}>set</PreviewToken>{" "}
        <PreviewToken color={p.operator}>-euo</PreviewToken>{" "}
        <PreviewToken color={p.variable}>pipefail</PreviewToken>
        {"\n"}
        <PreviewToken color={p.variable}>TARGET</PreviewToken>
        <PreviewToken color={p.operator}>=</PreviewToken>
        <PreviewToken color={p.string}>&quot;production&quot;</PreviewToken>
        {"\n"}
        <PreviewToken color={p.variable}>RETRIES</PreviewToken>
        <PreviewToken color={p.operator}>=</PreviewToken>
        <PreviewToken color={p.number}>3</PreviewToken>
        {"\n\n"}
        <PreviewToken color={p.function}>verify_release</PreviewToken>() {"{\n"}
        {"  "}
        <PreviewToken color={p.function}>curl</PreviewToken>{" "}
        <PreviewToken color={p.operator}>-fsSL</PreviewToken>{" "}
        <PreviewToken color={p.string}>&quot;https://huefy.tech/health&quot;</PreviewToken>
        {"\n"}
        {"  "}
        <PreviewToken color={p.keyword}>return</PreviewToken>{" "}
        <PreviewToken color={p.number}>0</PreviewToken>
        {"\n}"}
      </>
    ),
  },
  {
    key: "json",
    fileName: "theme.json",
    render: (p) => (
      <>
        {"{\n  "}
        <PreviewToken color={p.property}>&quot;name&quot;</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.string}>&quot;Huefy Studio&quot;</PreviewToken>,{"\n  "}
        <PreviewToken color={p.property}>&quot;semanticHighlighting&quot;</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.keyword}>true</PreviewToken>,{"\n  "}
        <PreviewToken color={p.property}>&quot;contrastFloor&quot;</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken>{" "}
        <PreviewToken color={p.number}>4.5</PreviewToken>,{"\n  "}
        <PreviewToken color={p.property}>&quot;targets&quot;</PreviewToken>
        <PreviewToken color={p.operator}>:</PreviewToken> [
        <PreviewToken color={p.string}>&quot;vscode&quot;</PreviewToken>,{" "}
        <PreviewToken color={p.string}>&quot;ghostty&quot;</PreviewToken>,{" "}
        <PreviewToken color={p.string}>&quot;iterm2&quot;</PreviewToken>]{"\n}"}
      </>
    ),
  },
];

const SPECIMEN_BY_KEY: Readonly<Record<FeedSpecimenKey, CodeSpecimen>> = Object.freeze(
  CODE_SPECIMENS.reduce(
    (acc, specimen) => {
      acc[specimen.key] = specimen;
      return acc;
    },
    {} as Record<FeedSpecimenKey, CodeSpecimen>,
  ),
);

export const resolveCodeSpecimen = (item: FeedItem, fallbackIndex?: number): CodeSpecimen => {
  if (item.specimen && SPECIMEN_BY_KEY[item.specimen]) {
    return SPECIMEN_BY_KEY[item.specimen];
  }
  const idx =
    fallbackIndex !== undefined ? fallbackIndex : Math.abs(item.recipe.seed + item.recipe.hue);
  return CODE_SPECIMENS[idx % CODE_SPECIMENS.length];
};
