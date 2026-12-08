/**
 * Category template (live template) assembly.
 *
 * Wikidot combines a page with `<category>:_template` (`_template` for the
 * `_default` category) before compiling it. The template's `%%content%%` and
 * `%%content{n}%%` receive the page source, and the other page variables
 * receive the current page's values.
 *
 * Rules follow Wikidot's `WikiTransformation::assemblyTemplate` and
 * `Outdater::recompilePage`. The variable set follows the current Wikidot
 * documentation (doc:templates), which lists the ListPages page variables,
 * so the ListPages variable getters expand them.
 *
 * @module
 */
import type { PageRef, WikitextPageContext } from "@wdprlib/ast";
import { DEFAULT_INCLUDE_MAX_LENGTH } from "../parser/rules/block/module/include/resolve";
import { createVariableGetter } from "../parser/rules/block/module/listpages/template/getters";
import { scanTemplateVariables } from "../parser/rules/block/module/listpages/template/syntax";
import type {
  PageData,
  SiteContext,
  VariableContext,
} from "../parser/rules/block/module/listpages/types";

/** Page and site values used for the template's page variables. */
export interface CategoryTemplateVariables {
  /** The page being rendered. Its `content` is ignored; the page source is used. */
  page: PageData;
  site: SiteContext;
}

/** Template source and the current page's values, supplied by the host. */
export interface CategoryTemplateData extends CategoryTemplateVariables {
  /** Wikitext source of the `_template` page. */
  source: string;
}

/** A template source split at its first `====` line. */
export interface CategoryTemplateParts {
  /** Trimmed part above the first `====` line; the whole template, untrimmed, when there is none. */
  body: string;
  /**
   * Text below the first `====` line, or `null` without one. Wikidot uses it
   * as the initial content of new pages, and data forms place `[[form]]` here.
   */
  defaultContent: string | null;
}

export interface CategoryTemplateAssembleOptions {
  /** Maximum length of the assembled source (default: 1,000,000). */
  maxLength?: number;
}

export interface CategoryTemplateAssembly extends CategoryTemplateParts {
  /** Whether the template is a live template and was applied. */
  applied: boolean;
  /** Assembled source, or the page source unchanged when not applied. */
  source: string;
  /** True when the assembled source would exceed `maxLength`; the page source is kept. */
  reachedMaxLength: boolean;
}

/** Wikidot does not apply templates to hidden pages such as `_template` itself. */
const HIDDEN_PAGE_PATTERN = /(^|:)_/;
const DEFAULT_CATEGORY_PREFIX = /^_default:/i;
/** Characters PHP's trim() removes; JavaScript's trim() also drops U+3000 indentation. */
const PHP_TRIM_CHARS = new Set([" ", "\t", "\n", "\r", "\0", "\v"]);
const SEPARATOR_LINE_PATTERN = /^={4,}$/m;
/** Matched before any other variable, as Wikidot does, so a stray `%%` cannot hide it. */
const CONTENT_VARIABLE_PATTERN = /%%content(?:\{([0-9]+)\})?%%/g;
/**
 * Modules whose bodies keep their own `%%...%%` variables: Wikidot's list
 * (ListPages, NextPage, PreviousPage, Feed, FrontForum) plus ListUsers, which
 * WDPR also expands per item. Module names match case-insensitively, as WDPR
 * resolves them.
 */
const PROTECTED_MODULE_OPEN =
  /^\[\[module\s+(?:ListPages|NextPage|PreviousPage|Feed|FrontForum|ListUsers)/gim;
const PROTECTED_MODULE_CLOSE = /\n\[\[\/module\]\]/gi;
const NESTED_MODULE_OPEN = /^\[\[module/im;

/**
 * Returns the template page for `page`, or `null` for hidden pages
 * (a name or category starting with `_`), which Wikidot never templates.
 * The category comes from `fullName`.
 */
export function getCategoryTemplateRef(page: WikitextPageContext): PageRef | null {
  const fullName = page.fullName.replace(DEFAULT_CATEGORY_PREFIX, "");
  if (HIDDEN_PAGE_PATTERN.test(fullName) || page.unixName?.startsWith("_")) return null;
  const separator = fullName.indexOf(":");
  const category = separator === -1 ? "_default" : fullName.slice(0, separator);
  return {
    site: null,
    page: category.toLowerCase() === "_default" ? "_template" : `${category}:_template`,
  };
}

/** Whether `page` is a template page, which Wikidot renders with `====` as plain text. */
export function isCategoryTemplatePage(page: WikitextPageContext): boolean {
  const name = page.fullName.slice(page.fullName.indexOf(":") + 1);
  return name.toLowerCase() === "_template";
}

/** Splits a template at its first `====` line. */
export function splitCategoryTemplate(template: string): CategoryTemplateParts {
  const match = SEPARATOR_LINE_PATTERN.exec(template);
  // Wikidot trims only a split template, so an escaped trailing `==== ` survives.
  if (!match) return { body: template, defaultContent: null };
  return {
    body: phpTrim(template.slice(0, match.index)),
    defaultContent: template.slice(match.index + match[0].length).replace(/^\r?\n/, ""),
  };
}

/**
 * Assembles `source` into `template`.
 *
 * The template applies only when `%%content%%` or `%%content{n}%%` appears
 * outside protected module bodies. Its part above the first `====` line then
 * has every page variable replaced once: `%%content%%` is the trimmed page
 * source, `%%content{n}%%` the trimmed n-th `====` section. Substituted
 * values are not scanned again, and unknown variables become empty text.
 */
export function assembleCategoryTemplate(
  source: string,
  template: string,
  variables: CategoryTemplateVariables,
  options: CategoryTemplateAssembleOptions = {},
): CategoryTemplateAssembly {
  const parts = splitCategoryTemplate(template);
  const protectedRanges = findProtectedRanges(template);
  const notApplied = { ...parts, applied: false, source, reachedMaxLength: false };
  if (!hasContentVariable(template, protectedRanges)) return notApplied;

  const maxLength = options.maxLength ?? DEFAULT_INCLUDE_MAX_LENGTH;
  if (!Number.isSafeInteger(maxLength) || maxLength <= 0) {
    throw new RangeError(`Category template maxLength must be a positive integer: ${maxLength}`);
  }
  const bodyStart = parts.defaultContent === null ? 0 : phpTrimStartLength(template);
  const bodyEnd = bodyStart + parts.body.length;
  const renderVariable = createVariableRenderer(source, variables);
  const renderContent = createContentRenderer(source);

  let assembled = "";
  const append = (text: string): boolean => {
    if (assembled.length + text.length > maxLength) return false;
    assembled += text;
    return true;
  };
  const appendOtherVariables = (text: string): boolean => {
    let cursor = 0;
    for (const match of scanTemplateVariables(text)) {
      if (!append(text.slice(cursor, match.index))) return false;
      if (!append(renderVariable(match))) return false;
      cursor = match.index + match.raw.length;
    }
    return append(text.slice(cursor));
  };
  const appendVariables = (text: string): boolean => {
    let cursor = 0;
    for (const match of text.matchAll(CONTENT_VARIABLE_PATTERN)) {
      if (!appendOtherVariables(text.slice(cursor, match.index))) return false;
      if (!append(renderContent(match[1]))) return false;
      cursor = match.index + match[0].length;
    }
    return appendOtherVariables(text.slice(cursor));
  };

  let cursor = bodyStart;
  let withinLimit = true;
  for (const [start, end] of protectedRanges) {
    if (!withinLimit || start >= bodyEnd) break;
    if (end <= bodyStart) continue;
    const clippedStart = Math.max(start, bodyStart);
    const clippedEnd = Math.min(end, bodyEnd);
    withinLimit =
      appendVariables(template.slice(cursor, clippedStart)) &&
      append(template.slice(clippedStart, clippedEnd));
    cursor = clippedEnd;
  }
  withinLimit = withinLimit && appendVariables(template.slice(cursor, bodyEnd));

  if (!withinLimit) return { ...notApplied, reachedMaxLength: true };
  return { ...parts, applied: true, source: assembled, reachedMaxLength: false };
}

type VariableMatch = ReturnType<typeof scanTemplateVariables>[number];

/** `%%content%%` is the trimmed source; `%%content{n}%%` the trimmed n-th `====` section. */
function createContentRenderer(source: string): (section: string | undefined) => string {
  const sections = source.split(/^={4,}$/m).map(phpTrim);
  return (section) => {
    if (section === undefined) return phpTrim(source);
    return /^[1-9][0-9]*$/.test(section) ? (sections[Number(section) - 1] ?? "") : "";
  };
}

function createVariableRenderer(
  source: string,
  variables: CategoryTemplateVariables,
): (match: VariableMatch) => string {
  const context: VariableContext = {
    // Wikidot drops brackets from the title so %%title_linked%% stays one link.
    page: {
      ...variables.page,
      title: variables.page.title.replace(/[[\]]/g, ""),
      content: source,
    },
    index: 1,
    total: 1,
    site: variables.site,
  };
  return (match) =>
    createVariableGetter(
      match.name.toLowerCase(),
      match.braceParam,
      match.parenParam,
      match.format,
    )(context);
}

/**
 * Finds `[[module ListPages ...]]` style bodies, from the opener to the first
 * following `\n[[/module]]`. A body containing another line-start
 * `[[module` stays unprotected, as in Wikidot.
 */
function findProtectedRanges(template: string): [number, number][] {
  const ranges: [number, number][] = [];
  PROTECTED_MODULE_OPEN.lastIndex = 0;
  let open: RegExpExecArray | null;
  while ((open = PROTECTED_MODULE_OPEN.exec(template)) !== null) {
    const innerStart = open.index + open[0].length;
    PROTECTED_MODULE_CLOSE.lastIndex = innerStart;
    const close = PROTECTED_MODULE_CLOSE.exec(template);
    if (!close) break;
    const end = close.index + close[0].length;
    if (!NESTED_MODULE_OPEN.test(template.slice(innerStart, close.index))) {
      ranges.push([open.index, end]);
    }
    PROTECTED_MODULE_OPEN.lastIndex = end;
  }
  return ranges;
}

function hasContentVariable(template: string, protectedRanges: [number, number][]): boolean {
  // search() leaves lastIndex alone; matchAll() in assembly copies it.
  const isContent = (text: string) => text.search(CONTENT_VARIABLE_PATTERN) !== -1;
  let cursor = 0;
  for (const [start, end] of protectedRanges) {
    if (isContent(template.slice(cursor, start))) return true;
    cursor = end;
  }
  return isContent(template.slice(cursor));
}

function phpTrimStartLength(text: string): number {
  let start = 0;
  while (start < text.length && PHP_TRIM_CHARS.has(text[start]!)) start++;
  return start;
}

function phpTrim(text: string): string {
  const start = phpTrimStartLength(text);
  let end = text.length;
  while (end > start && PHP_TRIM_CHARS.has(text[end - 1]!)) end--;
  return text.slice(start, end);
}
