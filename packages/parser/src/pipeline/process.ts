import {
  DEFAULT_SETTINGS,
  extractReadableText,
  extractFirstParagraph,
  countCharacters,
  type Diagnostic,
  type PageRef,
  type WikitextPageContext,
} from "@wdprlib/ast";
import { parseWithIncludeDeferral } from "../parser/parse";
import { extractDataRequirements } from "../parser/rules/block/module/listpages/extract";
import type { AsyncIncludeFetcher, IncludeDependency } from "../parser/rules/block/module/include";
import {
  DEFAULT_INCLUDE_MAX_LENGTH,
  resolveIncludesAsyncWithTraceSelective,
} from "../parser/rules/block/module/include/resolve";
import type { DataProvider } from "../parser/rules/block/module/types-common";
import { resolveModulesWithAsyncParse } from "../parser/rules/block/module/resolution/resolve-async";
import { resolveRatings } from "../parser/rules/block/module/rate/resolve";
import {
  assembleCategoryTemplate,
  getCategoryTemplateRef,
  isCategoryTemplatePage,
} from "./category-template";
import type {
  ProcessedCategoryTemplate,
  ProcessedWikitextDocument,
  ProcessWikitextCallbackContext,
  ProcessWikitextOptions,
} from "./types";

const DEFAULT_MODULE_MAX_PASSES = 5;
const PIPELINE_DIAGNOSTIC_POSITION = {
  start: { line: 1, column: 1, offset: 0 },
  end: { line: 1, column: 1, offset: 0 },
};

export async function processWikitext<TPage extends WikitextPageContext>(
  source: string,
  options: ProcessWikitextOptions<TPage>,
): Promise<ProcessedWikitextDocument<TPage>> {
  const settings = options.settings ?? DEFAULT_SETTINGS;
  const callbackContext: ProcessWikitextCallbackContext<TPage> = {
    page: options.page,
    settings,
  };
  const dependencies: IncludeDependency[] = [];
  const diagnostics: Diagnostic[] = [];
  const fetchInclude = createRequestIncludeFetcher(
    options.dataProvider?.fetchInclude
      ? (pageRef) => options.dataProvider!.fetchInclude!(pageRef, callbackContext)
      : undefined,
  );
  const resolveSource = async (input: string): Promise<string> => {
    let expanded = input;
    if (fetchInclude) {
      const resolution = await resolveIncludesAsyncWithTraceSelective(
        input,
        fetchInclude,
        (reference) => isCurrentPageInclude(reference.location, options.page),
        {
          maxIterations: options.includeMaxIterations,
          maxLength: options.includeMaxLength,
          settings,
        },
      );
      dependencies.push(...resolution.dependencies);
      if (resolution.reachedMaxIterations) {
        diagnostics.push(
          createLimitDiagnostic(
            "include-resolution-limit",
            `Include expansion stopped after ${options.includeMaxIterations ?? 10} iterations.`,
          ),
        );
      }
      if (resolution.reachedMaxLength) {
        diagnostics.push(
          createLimitDiagnostic(
            "include-expansion-limit",
            `Include expansion stopped because the expanded source would exceed ${options.includeMaxLength ?? DEFAULT_INCLUDE_MAX_LENGTH} characters.`,
          ),
        );
      }
      expanded = resolution.source;
    }
    return expanded;
  };

  const disableContentSeparator = isCategoryTemplatePage(options.page);
  const parseSource = async (input: string) => {
    const expanded = await resolveSource(input);
    return parseWithIncludeDeferral(
      expanded,
      {
        settings,
        pageTags: options.page.tags,
        appendImplicitFootnoteBlock: false,
        disableContentSeparator,
      },
      (location) => isCurrentPageInclude(location, options.page),
    );
  };

  // Wikidot assembles the category template before compiling, so the
  // template's own includes expand together with the page's.
  const categoryTemplate = await applyCategoryTemplate(source, options, callbackContext);
  if (categoryTemplate?.reachedMaxLength) {
    diagnostics.push(
      createLimitDiagnostic(
        "category-template-length-limit",
        `Category template was not applied because the assembled source would exceed ${options.includeMaxLength ?? DEFAULT_INCLUDE_MAX_LENGTH} characters.`,
      ),
    );
  }
  const initial = await parseSource(categoryTemplate?.source ?? source);
  diagnostics.push(...initial.diagnostics);
  const dataProvider = createModuleDataProvider(options, callbackContext);
  const parseFragment = parseSource;
  let ast = initial.ast;
  const paginationState = { nextUnprefixed: 1 };
  const requestedPath = options.page.urlPath;
  const urlPath =
    !requestedPath || /^\/(?:[?#]|$)/.test(requestedPath)
      ? `/${options.page.fullName}${requestedPath?.slice(1) ?? ""}`
      : requestedPath;

  for (let pass = 0; pass < DEFAULT_MODULE_MAX_PASSES; pass++) {
    const extraction = extractDataRequirements(ast);
    if (pass > 0 && !hasResolvableRequirements(extraction.requirements, options.dataProvider)) {
      break;
    }

    const resolved = await resolveModulesWithAsyncParse(ast, dataProvider, {
      parse: parseFragment,
      compiledListPagesTemplates: extraction.compiledListPagesTemplates,
      compiledListUsersTemplates: extraction.compiledListUsersTemplates,
      requirements: extraction.requirements,
      urlPath,
      paginationState,
      pageTags: options.page.tags,
    });
    ast = resolved.ast;
    diagnostics.push(...resolved.diagnostics);
  }

  if (hasResolvableRequirements(extractDataRequirements(ast).requirements, options.dataProvider)) {
    diagnostics.push(
      createLimitDiagnostic(
        "module-resolution-limit",
        `Module resolution stopped after ${DEFAULT_MODULE_MAX_PASSES} passes.`,
      ),
    );
  }

  ast = await resolveRatings(ast, dataProvider.fetchRatings);
  const readableText = extractReadableText(ast, options.readableText);

  return {
    ast,
    readableText,
    firstParagraph: extractFirstParagraph(ast, options.readableText),
    characterCount: countCharacters(readableText),
    page: options.page,
    settings,
    diagnostics,
    dependencies,
    ...(categoryTemplate && { categoryTemplate: categoryTemplate.document }),
  };
}

async function applyCategoryTemplate<TPage extends WikitextPageContext>(
  source: string,
  options: ProcessWikitextOptions<TPage>,
  context: ProcessWikitextCallbackContext<TPage>,
): Promise<
  { source: string; document: ProcessedCategoryTemplate; reachedMaxLength: boolean } | undefined
> {
  const provider = options.dataProvider;
  // Templates belong to wiki pages; forum posts and messages never use them.
  if (!provider?.fetchCategoryTemplate || !context.settings.enablePageSyntax) return undefined;
  const ref = getCategoryTemplateRef(options.page);
  if (!ref) return undefined;

  const template = await Promise.resolve()
    .then(() => provider.fetchCategoryTemplate!(ref, context))
    .catch(() => null);
  if (!template) {
    return {
      source,
      document: { ref, applied: false, defaultContent: null },
      reachedMaxLength: false,
    };
  }
  const assembly = assembleCategoryTemplate(source, template.source, template, {
    maxLength: options.includeMaxLength,
  });
  return {
    source: assembly.source,
    document: { ref, applied: assembly.applied, defaultContent: assembly.defaultContent },
    reachedMaxLength: assembly.reachedMaxLength,
  };
}

function isCurrentPageInclude(location: PageRef, page: WikitextPageContext): boolean {
  if (location.site !== null) {
    if (!page.site || location.site.toLowerCase() !== page.site.toLowerCase()) return false;
  }

  const target = location.page.toLowerCase();
  return target === page.fullName.toLowerCase() || target === page.unixName?.toLowerCase();
}

function hasResolvableRequirements(
  requirements: ReturnType<typeof extractDataRequirements>["requirements"],
  provider:
    | {
        fetchListPages?: unknown;
        fetchListUsers?: unknown;
        fetchTagCloud?: unknown;
      }
    | undefined,
): boolean {
  return Boolean(
    (provider?.fetchListPages && requirements.listPages.length > 0) ||
    (provider?.fetchListUsers && requirements.listUsers.length > 0) ||
    (provider?.fetchTagCloud && requirements.tagCloud.length > 0),
  );
}

function createLimitDiagnostic(code: string, message: string): Diagnostic {
  return {
    severity: "warning",
    code,
    message,
    position: PIPELINE_DIAGNOSTIC_POSITION,
  };
}

function createModuleDataProvider<TPage extends WikitextPageContext>(
  options: ProcessWikitextOptions<TPage>,
  context: ProcessWikitextCallbackContext<TPage>,
): DataProvider {
  const provider = options.dataProvider;
  return {
    fetchRatings: provider?.fetchRatings
      ? (refs) => provider.fetchRatings!(refs, context)
      : undefined,
    fetchListPages: provider?.fetchListPages
      ? (query, requirement) => provider.fetchListPages!(query, requirement, context)
      : undefined,
    fetchListUsers: provider?.fetchListUsers
      ? (requirement) => provider.fetchListUsers!(requirement, context)
      : undefined,
    fetchTagCloud: provider?.fetchTagCloud
      ? (requirement) => provider.fetchTagCloud!(requirement, context)
      : undefined,
    getPageTags: () => options.page.tags,
  };
}

function createRequestIncludeFetcher(
  fetcher: AsyncIncludeFetcher | undefined,
): AsyncIncludeFetcher | undefined {
  if (!fetcher) return undefined;
  const cache = new Map<string, Promise<string | null>>();
  return (pageRef: PageRef): Promise<string | null> => {
    const key = `${pageRef.site ?? ""}:${pageRef.page.toLowerCase()}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const result = fetcher(pageRef).catch(() => null);
    cache.set(key, result);
    return result;
  };
}
