/**
 * Wikidot markup parser.
 *
 * This package converts Wikidot wikitext source into an abstract syntax
 * tree (AST) defined by `@wdprlib/ast`. It also provides module-resolution
 * utilities for dynamic constructs such as `[[module ListPages]]`,
 * `[[module ListUsers]]`, `[[include]]`, and `[[iftags]]`.
 *
 * Typical usage:
 *
 * ```ts
 * import { parse } from "@wdprlib/parser";
 *
 * const { ast, diagnostics } = parse("**bold** and //italic//");
 * ```
 *
 * For server-side module resolution, see {@link extractDataRequirements},
 * {@link resolveModules}, and {@link resolveIncludes}.
 *
 * @packageDocumentation
 */

export { buildInfo } from "./build-info.generated";
export type { RatingRef, RatingVote, RatingAggregate, RatingState } from "@wdprlib/ast";

// Re-export AST types and utilities from @wdprlib/ast
export type {
  Position,
  Point,
  Version,
  Element,
  SyntaxTree,
  ContainerType,
  ContainerData,
  AttributeMap,
  VariableMap,
  Alignment,
  LinkType,
  LinkLocation,
  LinkLabel,
  PageRef,
  ImageSource,
  FloatAlignment,
  ListType,
  ListItem,
  ListData,
  CodeBlockData,
  TabData,
  TableCell,
  TableRow,
  TableData,
  DefinitionListItem,
  Module,
  CollapsibleData,
  ClearFloat,
  AnchorTarget,
  HeaderType,
  AlignType,
  HeadingLevel,
  Heading,
  DateItem,
  Embed,
  TocEntry,
  // Gallery
  GallerySize,
  GalleryOrder,
  GalleryItem,
  GalleryContent,
  GalleryData,
  // Diagnostics
  Diagnostic,
  DiagnosticSeverity,
  ParseResult,
} from "@wdprlib/ast";
export {
  createPoint,
  createPosition,
  text,
  container,
  paragraph,
  bold,
  italics,
  heading,
  lineBreak,
  horizontalRule,
  link,
  list,
  listItemElements,
  listItemSubList,
} from "@wdprlib/ast";

// Wikitext settings (re-exported from @wdprlib/ast)
export type { WikitextMode, WikitextSettings } from "@wdprlib/ast";
export { createSettings, DEFAULT_SETTINGS } from "@wdprlib/ast";

// Lexer
export type { TokenType, Token, LexerOptions } from "./lexer";
export { Lexer, tokenize, createToken } from "./lexer";

// Parser
export type { ParserOptions } from "./parser";
export { Parser, parse } from "./parser";

// High-level parser pipeline
export {
  processWikitext,
  assembleCategoryTemplate,
  getCategoryTemplateRef,
  isCategoryTemplatePage,
  splitCategoryTemplate,
} from "./pipeline";
export type {
  CategoryTemplateAssembleOptions,
  CategoryTemplateAssembly,
  CategoryTemplateData,
  CategoryTemplateParts,
  CategoryTemplateVariables,
  ProcessedCategoryTemplate,
  ProcessedWikitextDocument,
  ProcessWikitextCallbackContext,
  ProcessWikitextDataProvider,
  ProcessWikitextOptions,
} from "./pipeline";

// Modules (ListPages, ListUsers, IfTags, Include, etc.)
export type {
  // ListPages query types
  ListPagesQuery,
  ListPagesVariable,
  // Data requirement types
  ListPagesDataRequirement,
  DataRequirements,
  // External data types
  UserInfo,
  PageData,
  PageMetadataValue,
  SiteContext,
  ListPagesExternalData,
  // Callback types
  ListPagesDataFetcher,
  DataProvider,
  RatingsFetcher,
  // Template types
  VariableContext,
  CompiledTemplate,
  // Extraction types
  ExtractionResult,
  // Resolution types
  ParseFunction,
  ModuleParseResult,
  ModuleSourceTransform,
  ResolveOptions,
  // Include resolution
  IncludeFetcher,
  AsyncIncludeFetcher,
  ResolveIncludesOptions,
  IncludeReference,
  IncludeDependency,
  IncludeIterationTrace,
  ResolveIncludesTraceResult,
  // ListUsers types
  ListUsersVariable,
  ListUsersUserData,
  ListUsersDataRequirement,
  ListUsersExternalData,
  ListUsersDataFetcher,
  ListUsersVariableContext,
  ListUsersCompiledTemplate,
  // TagCloud types
  TagCloudDataRequirement,
  TagCloudTagData,
  TagCloudExternalData,
  TagCloudDataFetcher,
  TagCloudModuleData,
  // Normalized query types
  NormalizedListPagesQuery,
  NormalizedTags,
  NormalizedCategory,
  NormalizedOrder,
  NormalizedParent,
  NormalizedDateSelector,
  NormalizedNumericSelector,
} from "./parser/rules/block/module/index";
export {
  extractDataRequirements,
  resolveModules,
  STYLE_SLOT_PREFIX,
  compileTemplate,
  // Include resolution
  extractIncludeReferences,
  resolveIncludes,
  resolveIncludesAsync,
  resolveIncludesAsyncWithTrace,
  resolveIncludesWithTrace,
  // IfTags source-level preprocessing (run between include expansion and parse)
  preprocessIftags,
  // Query normalization (for advanced use cases)
  normalizeQuery,
  parseTags,
  parseCategory,
  parseOrder,
  parseParent,
  parseDateSelector,
  parseNumericSelector,
  definePageData,
  matchesListPagesSelectors,
  // ListUsers
  extractListUsersVariables,
  compileListUsersTemplate,
  isListUsersModule,
  resolveListUsers,
  // TagCloud
  isTagCloudModule,
  resolveTagCloud,
} from "./parser/rules/block/module/index";
