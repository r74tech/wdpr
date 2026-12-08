/**
 * Post-parse replacement of ListPages date placeholders.
 *
 * Text and raw runs become `date` elements, which render as the
 * `<span class="odate time_<unix> format_...">` Wikidot emits. Strings that
 * cannot hold an element (attribute values, URLs, link labels, code bodies,
 * conditions) receive the span's visible label instead, so the surrounding
 * markup stays intact.
 *
 * @module
 */

import type { Element, SyntaxTree } from "@wdprlib/ast";
import { getModuleParseAst, type ModuleParseResult } from "../../types";
import { mapElementChildren } from "../../walk";
import {
  ODATE_PLACEHOLDER_OPEN,
  ODATE_PLACEHOLDER_PATTERN,
  decodeOdateFormat,
  stripOdateMarkers,
} from "../template/odate";
import { formatDate } from "../template/format";

/** Format Wikidot attaches when the variable has no `|format`. */
const DEFAULT_ODATE_FORMAT = "%e %b %Y, %H:%M|agohover";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Replace date placeholders in a parsed ListPages fragment.
 *
 * Must run before the fragment is registered with the module document
 * registry, because footnote bodies are tracked by element identity there.
 *
 * @param result - Parse result of the fragment source.
 * @param source - The source that was parsed; skips work when it has no placeholder.
 */
export function resolveOdatePlaceholders(
  result: ModuleParseResult,
  source: string,
): ModuleParseResult {
  if (!source.includes(ODATE_PLACEHOLDER_OPEN)) return result;
  const ast = getModuleParseAst(result);
  const withElements: SyntaxTree = {
    ...ast,
    elements: mapElements(ast.elements),
    ...(ast.footnotes ? { footnotes: ast.footnotes.map(mapElements) } : {}),
  };
  const resolved = replaceStrings(withElements) as SyntaxTree;
  return "ast" in result ? { ...result, ast: resolved } : resolved;
}

function mapElements(elements: Element[]): Element[] {
  const output: Element[] = [];
  let textRun: Extract<Element, { element: "text" }>[] = [];
  const flushText = (): void => {
    const joined = textRun.map((element) => element.data).join("");
    if (joined.includes(ODATE_PLACEHOLDER_OPEN)) output.push(...splitPlaceholders(joined, "text"));
    else output.push(...textRun);
    textRun = [];
  };

  for (const element of elements) {
    if (element.element === "text") {
      textRun.push(element);
      continue;
    }
    flushText();
    if (element.element === "raw" && element.data.includes(ODATE_PLACEHOLDER_OPEN)) {
      output.push(...splitPlaceholders(element.data, "raw"));
    } else {
      output.push(mapChildren(element));
    }
  }
  flushText();
  return output;
}

function mapChildren(element: Element): Element {
  if (element.element === "if" || element.element === "ifexpr") {
    return {
      ...element,
      data: {
        ...element.data,
        // oxlint-disable-next-line unicorn/no-thenable -- public AST branch name
        then: mapElements(element.data.then),
        else: mapElements(element.data.else),
      },
    } as Element;
  }
  if (element.element === "bibliography-block") {
    return {
      ...element,
      data: {
        ...element.data,
        entries: element.data.entries.map((entry) => ({
          ...entry,
          key: mapElements(entry.key),
          value: mapElements(entry.value),
        })),
      },
    };
  }
  return mapElementChildren(element, mapElements);
}

/** Split a text or raw string into literal runs and date elements. */
function splitPlaceholders(value: string, kind: "text" | "raw"): Element[] {
  const elements: Element[] = [];
  const pushLiteral = (literal: string): void => {
    const cleaned = stripOdateMarkers(literal);
    if (cleaned !== "") elements.push({ element: kind, data: cleaned });
  };
  let lastIndex = 0;
  for (const match of value.matchAll(ODATE_PLACEHOLDER_PATTERN)) {
    pushLiteral(value.slice(lastIndex, match.index));
    const date = createDateElement(Number(match[1]), match[2]);
    // Wikidot keeps the odate span inside the raw text's pre-wrap span.
    elements.push(kind === "raw" ? wrapPreWrap(date) : date);
    lastIndex = match.index + match[0].length;
  }
  pushLiteral(value.slice(lastIndex));
  return elements;
}

function wrapPreWrap(element: Element): Element {
  return {
    element: "container",
    data: { type: "span", attributes: { style: "white-space: pre-wrap;" }, elements: [element] },
  };
}

/**
 * Build the element `[[date <timestamp> format="..."]]` would parse to. An
 * explicit format is kept verbatim (Wikidot adds no `|agohover`), and an empty
 * one drops the format class.
 */
function createDateElement(timestamp: number, encodedFormat: string | undefined): Element {
  const format =
    encodedFormat === undefined ? DEFAULT_ODATE_FORMAT : decodeOdateFormat(encodedFormat);
  return {
    element: "date",
    data: {
      value: { timestamp, timezone: "UTC" },
      format: format === "" ? null : format,
      hover: format.split("|").slice(1).includes("agohover"),
    },
  };
}

/** Replace remaining placeholders in any string field. Runs before registration, so copying is safe. */
function replaceStrings(value: unknown): unknown {
  if (typeof value === "string") {
    if (!value.includes(ODATE_PLACEHOLDER_OPEN)) return value;
    return stripOdateMarkers(
      value.replace(
        ODATE_PLACEHOLDER_PATTERN,
        (_, timestamp: string, encodedFormat: string | undefined) =>
          formatOdateText(Number(timestamp), encodedFormat),
      ),
    );
  }
  if (Array.isArray(value)) return value.map(replaceStrings);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceStrings(item)]),
    );
  }
  return value;
}

/**
 * Text for a placeholder that cannot become an element. An explicit format is
 * applied server-side so values such as `?day=%%created_at|%Y-%m-%d%%` stay
 * usable; otherwise the span's label is used.
 */
function formatOdateText(timestamp: number, encodedFormat: string | undefined): string {
  const pattern =
    encodedFormat === undefined ? "" : (decodeOdateFormat(encodedFormat).split("|")[0] ?? "");
  return pattern === ""
    ? formatOdateLabel(timestamp)
    : formatDate(new Date(timestamp * 1000), pattern);
}

/** The UTC label render puts inside the odate span, e.g. `25 Jul 2008 20:49`. */
function formatOdateLabel(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}
