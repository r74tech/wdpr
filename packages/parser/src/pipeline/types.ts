import type {
  Diagnostic,
  PageRef,
  SyntaxTree,
  WikitextPageContext,
  WikitextSettings,
  RatingRef,
  RatingState,
  ReadableTextOptions,
} from "@wdprlib/ast";
import type { IncludeDependency } from "../parser/rules/block/module/include";
import type { CategoryTemplateData } from "./category-template";
import type {
  ListPagesDataRequirement,
  ListPagesExternalData,
  NormalizedListPagesQuery,
} from "../parser/rules/block/module/listpages/types";
import type {
  ListUsersDataRequirement,
  ListUsersExternalData,
} from "../parser/rules/block/module/listusers/types";
import type {
  TagCloudDataRequirement,
  TagCloudExternalData,
} from "../parser/rules/block/module/tagcloud/types";

export interface ProcessWikitextCallbackContext<TPage extends WikitextPageContext> {
  page: TPage;
  settings: WikitextSettings;
}

export interface ProcessWikitextDataProvider<TPage extends WikitextPageContext> {
  /**
   * Read only authorized, registered ratings in context.page, including declarations
   * from its includes. Keys match exactly. Omit no-rate and inaccessible references.
   * Main category policy and custom policies are independent. Votes belong to page + ref.
   * ListPages/ListUsers output cannot declare ratings, including its nested includes.
   * The host owns registration, aggregation and invalidation when included declarations change.
   */
  fetchRatings?: (
    refs: readonly RatingRef[],
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<readonly RatingState[]>;
  fetchInclude?: (
    pageRef: PageRef,
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<string | null>;
  /**
   * Return the category template `templateRef` (`<category>:_template`, or
   * `_template` for the `_default` category) with the current page's variable
   * values, or null when the template page does not exist. Not called for
   * hidden pages (a name or category starting with `_`). The template is
   * assembled before include expansion; the host owns invalidating pages
   * when their template changes.
   */
  fetchCategoryTemplate?: (
    templateRef: PageRef,
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<CategoryTemplateData | null | undefined>;
  fetchListPages?: (
    query: NormalizedListPagesQuery,
    requirement: ListPagesDataRequirement,
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<ListPagesExternalData | null | undefined>;
  fetchListUsers?: (
    requirement: ListUsersDataRequirement,
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<ListUsersExternalData | null | undefined>;
  fetchTagCloud?: (
    requirement: TagCloudDataRequirement,
    context: ProcessWikitextCallbackContext<TPage>,
  ) => Promise<TagCloudExternalData | null | undefined>;
}

export interface ProcessWikitextOptions<TPage extends WikitextPageContext> {
  page: TPage;
  settings?: WikitextSettings;
  dataProvider?: ProcessWikitextDataProvider<TPage>;
  includeMaxIterations?: number;
  /** Maximum length of the include-expanded source (default: 1,000,000). See `ResolveIncludesOptions.maxLength`. */
  includeMaxLength?: number;
  readableText?: ReadableTextOptions;
}

export interface ProcessedWikitextDocument<
  TPage extends WikitextPageContext = WikitextPageContext,
> {
  ast: SyntaxTree;
  readableText: string;
  /** First nonempty body paragraph, excluding headings and appended footnotes. */
  firstParagraph: string;
  characterCount: number;
  page: TPage;
  settings: WikitextSettings;
  diagnostics: Diagnostic[];
  dependencies: IncludeDependency[];
  /** Category template lookup for this page; absent when none was requested. */
  categoryTemplate?: ProcessedCategoryTemplate;
}

export interface ProcessedCategoryTemplate {
  ref: PageRef;
  /** False when the template page is missing or is not a live template. */
  applied: boolean;
  /** Text below the template's first `====` line, or null (see splitCategoryTemplate). */
  defaultContent: string | null;
}
