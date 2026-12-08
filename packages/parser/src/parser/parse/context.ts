import { DEFAULT_SETTINGS, type PageRef } from "@wdprlib/ast";
import type { Token } from "../../lexer";
import { blockFallbackRule, blockRules, inlineRules, type ParseContext } from "../rules";
import { splitSpansAtDivBoundaries } from "../rules/inline/span/block-split";
import type { PipelineParserOptions } from "./options";

const blockRulesWithoutContentSeparator = blockRules.filter(
  (rule) => rule.name !== "content-separator",
);

export function createParseContext(
  tokens: Token[],
  options: PipelineParserOptions = {},
  deferInclude?: (location: PageRef) => boolean,
): ParseContext {
  const ctx: ParseContext = {
    tokens,
    pos: 0,
    version: options.version ?? "wikidot",
    trackPositions: options.trackPositions ?? true,
    settings: options.settings ?? DEFAULT_SETTINGS,
    appendImplicitFootnoteBlock: options.appendImplicitFootnoteBlock ?? true,
    deferInclude,
    footnotes: [],
    tocEntries: [],
    codeBlocks: [],
    htmlBlocks: [],
    bibcites: [],
    diagnostics: [],
    blockRules: options.disableContentSeparator ? blockRulesWithoutContentSeparator : blockRules,
    blockFallbackRule,
    inlineRules,
    scope: {
      footnoteBlockParsed: false,
    },
  };
  ctx.tokens = splitSpansAtDivBoundaries(ctx);
  return ctx;
}
