import { describe, expect, it } from "bun:test";
import {
  processWikitext,
  type CategoryTemplateData,
  type PageData,
  type ProcessWikitextDataProvider,
  type SiteContext,
} from "@wdprlib/parser";
import {
  DEFAULT_SETTINGS,
  createSettings,
  type Element,
  type PageRef,
  type WikitextPageContext,
} from "@wdprlib/ast";
import { renderWikitext } from "@wdprlib/render";
import { getAllText } from "../../helpers";
import { createFixturePageFetcher } from "../module/include/fixture-pages";

const pageContext: WikitextPageContext = {
  fullName: "docs:pipeline",
  unixName: "pipeline",
  tags: ["component"],
  urlPath: "/docs:pipeline/offset/0",
};

function pageData(title = "Generated"): PageData {
  return {
    name: "generated",
    category: "_default",
    fullname: "generated",
    title,
    createdAt: new Date("2026-07-23T00:00:00Z"),
    updatedAt: new Date("2026-07-23T00:00:00Z"),
    tags: [],
    hiddenTags: [],
    children: 0,
    comments: 0,
    size: 0,
    rating: 0,
    ratingVotes: 0,
    revisions: 1,
  };
}

function siteContext(): SiteContext {
  return { name: "test", title: "Test", domain: "test.example" };
}

function listPagesProvider(
  overrides: Partial<ProcessWikitextDataProvider<WikitextPageContext>> = {},
): ProcessWikitextDataProvider<WikitextPageContext> {
  return {
    fetchListPages: async () => ({
      pages: [pageData()],
      totalCount: 1,
      site: siteContext(),
    }),
    ...overrides,
  };
}

describe("processWikitext", () => {
  it("keeps pagination identities across includes and secondary content expansion", async () => {
    const nested = '[[module ListPages perPage="1" wrapper="no"]]\n%%title%%\n[[/module]]';
    const queries: { offset?: number; limit?: number }[] = [];
    const document = await processWikitext(
      [
        '[[module ListPages limit="1"]]\n%%content%%\n[[/module]]',
        "[[include listing]]",
        '[[module ListPages perPage="1" urlAttrPrefix="other"]]\n%%title%%\n[[/module]]',
      ].join("\n"),
      {
        page: { ...pageContext, urlPath: "/docs:pipeline/p2/2/p3/3/other_p/4" },
        dataProvider: listPagesProvider({
          fetchInclude: async () => nested,
          fetchListPages: async (query, requirement) => {
            queries.push(query);
            return {
              pages: [
                {
                  ...pageData(`item-${query.offset}`),
                  content: requirement.neededVariables.includes("content") ? nested : "",
                },
              ],
              totalCount: 10,
              site: siteContext(),
            };
          },
        }),
      },
    );
    expect(queries.map((query) => query.offset)).toEqual([0, 1, 3, 2]);
    const { html } = await renderWikitext(document);
    expect(html).toContain("page 2 of 10");
    expect(html).toContain("page 3 of 10");
    expect(html).toContain("page 4 of 10");
    expect(html).toContain('href="/docs:pipeline/p2/2/other_p/4/p3/2"');
  });

  it.each([undefined, "/"])("uses the page name as the pagination URL for %s", async (urlPath) => {
    const document = await processWikitext("[[module ListPages]]\n%%title%%\n[[/module]]", {
      page: { fullName: "test", tags: [], urlPath },
      dataProvider: listPagesProvider({
        fetchListPages: async () => ({ pages: [pageData()], totalCount: 21, site: siteContext() }),
      }),
    });
    const { html } = await renderWikitext(document, {
      i18n: { locale: "ja", messages: { "pager.next": "次 »" } },
    });
    expect(html).toContain('<a href="/test/p/2">次 »</a>');
  });

  it("resolves snake_case ListPages attributes before calling the data provider", async () => {
    let received: unknown;

    await processWikitext(
      [
        '[[module ListPages created_by="@URL|fallback" created_at="@URL|2024" updated_at="@URL|2025" per_page="@URL|5" _status="open"]]',
        "%%title%%",
        "[[/module]]",
      ].join("\n"),
      {
        page: {
          ...pageContext,
          urlPath: "/docs:pipeline/created-by/user/created-at/2026/updated-at/2027/per-page/7",
        },
        dataProvider: listPagesProvider({
          fetchListPages: async (query) => {
            received = query;
            return { pages: [], totalCount: 0, site: siteContext() };
          },
        }),
      },
    );

    expect(received).toMatchObject({
      createdBy: "user",
      createdAt: { type: "year", year: 2026 },
      updatedAt: { type: "year", year: 2027 },
      perPage: 7,
      dataFormFields: { status: "open" },
    });
  });

  it("propagates one page and settings context to include and module callbacks", async () => {
    const contexts: unknown[] = [];
    const settings = {
      ...DEFAULT_SETTINGS,
      useTrueIds: false,
    };

    const document = await processWikitext(
      ["[[include shared]]", '[[module ListPages range="." limit="1"]]x[[/module]]'].join("\n"),
      {
        page: pageContext,
        settings,
        dataProvider: {
          fetchInclude: async (_pageRef, context) => {
            contexts.push(context);
            return "included";
          },
          fetchListPages: async (_query, _requirement, context) => {
            contexts.push(context);
            return {
              pages: [pageData()],
              totalCount: 1,
              site: siteContext(),
            };
          },
        },
      },
    );

    expect(contexts).toHaveLength(2);
    expect(contexts[0]).toBe(contexts[1]);
    expect(contexts[0]).toEqual({ page: pageContext, settings });
    expect(document.page).toBe(pageContext);
    expect(document.settings).toBe(settings);
  });

  it("merges ListPages HTML, footnotes, CSS, code and TOC side channels", async () => {
    const source = [
      '[[module ListPages range="." limit="1"]]',
      "+ %%title%%",
      "[[html]]<p>list-pages</p>[[/html]]",
      "[[footnote]]ListPages note[[/footnote]]",
      "[[code]]list-pages-code[[/code]]",
      "[[module CSS]]",
      ".list-pages { color: red; }",
      "[[/module]]",
      "[[/module]]",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: listPagesProvider(),
    });

    expect(document.ast["html-blocks"]).toEqual(["<p>list-pages</p>"]);
    expect(document.ast.footnotes).toHaveLength(1);
    expect(document.ast.styles).toEqual([".list-pages { color: red; }"]);
    expect(document.ast["code-blocks"]?.[0]?.contents).toBe("list-pages-code");
    expect(document.ast["table-of-contents"]).toHaveLength(1);
  });

  it("merges every ListUsers side channel", async () => {
    const source = [
      '[[module ListUsers users="."]]',
      "+ %%title%%",
      "[[html]]<p>list-users</p>[[/html]]",
      "[[footnote]]ListUsers note[[/footnote]]",
      "[[code]]list-users-code[[/code]]",
      "[[module CSS]]",
      ".list-users { color: blue; }",
      "[[/module]]",
      "[[/module]]",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: {
        fetchListUsers: async () => ({
          user: { number: 1, title: "Alice", name: "alice" },
        }),
      },
    });

    expect(document.ast["html-blocks"]).toEqual(["<p>list-users</p>"]);
    expect(document.ast.footnotes).toHaveLength(1);
    expect(document.ast.styles).toEqual([".list-users { color: blue; }"]);
    expect(document.ast["code-blocks"]?.[0]?.contents).toBe("list-users-code");
    expect(document.ast["table-of-contents"]).toHaveLength(1);
  });

  it("expands includes generated by modules and combines dependency order", async () => {
    const sources: Record<string, string> = {
      top: "top\n[[include nested]]",
      nested: "nested",
      generated: "generated\n[[include generated-child]]",
      "generated-child": "child",
    };
    const fetchCount = new Map<string, number>();
    const source = [
      "[[include top]]",
      '[[module ListPages range="." limit="1"]]',
      "%%title%%",
      "[[/module]]",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: listPagesProvider({
        fetchListPages: async () => ({
          pages: [pageData("[[include generated]]\n[[include nested]]")],
          totalCount: 1,
          site: siteContext(),
        }),
        fetchInclude: async ({ page }) => {
          fetchCount.set(page, (fetchCount.get(page) ?? 0) + 1);
          return sources[page] ?? null;
        },
      }),
    });

    expect(document.dependencies.map((item) => item.location.page)).toEqual([
      "top",
      "nested",
      "generated",
      "nested",
      "generated-child",
    ]);
    expect(fetchCount.get("nested")).toBe(1);
  });

  it("keeps HTML and footnote order across top-level and multiple modules", async () => {
    const source = [
      "[[html]]top[[/html]]",
      "[[footnote]]top note[[/footnote]]",
      '[[module ListPages range="." limit="1"]]',
      "[[html]]pages[[/html]]",
      "[[footnote]]pages note[[/footnote]]",
      "[[/module]]",
      '[[module ListUsers users="."]]',
      "[[html]]users[[/html]]",
      "[[footnote]]users note[[/footnote]]",
      "[[/module]]",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: listPagesProvider({
        fetchListUsers: async () => ({
          user: { number: 1, title: "Alice", name: "alice" },
        }),
      }),
    });

    expect(document.ast["html-blocks"]).toEqual(["top", "pages", "users"]);
    expect(document.ast.footnotes).toHaveLength(3);
    expect(countElements(document.ast.elements, "footnote-block")).toBe(1);
  });

  it("combines initial and module parse diagnostics", async () => {
    const source = [
      '[[module ListPages range="." limit="1"]]',
      "[[code]]module unclosed",
      "[[/module]]",
      "[[div]]",
      "top unclosed",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: listPagesProvider(),
    });

    expect(document.diagnostics.filter((item) => item.code === "unclosed-block")).toHaveLength(2);
  });

  it("keeps only the first explicit footnote block", async () => {
    const source = [
      '[[footnoteblock title="Top"]]',
      '[[module ListPages range="." limit="1"]]',
      '[[footnoteblock title="Generated"]]',
      "[[/module]]",
    ].join("\n");

    const document = await processWikitext(source, {
      page: pageContext,
      dataProvider: listPagesProvider(),
    });

    const blocks = collectElements(document.ast.elements, "footnote-block");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.element === "footnote-block" ? blocks[0].data.title : null).toBe("Top");
  });

  it("resolves modules generated through includes across additional passes", async () => {
    const calls: string[] = [];
    const document = await processWikitext(
      ['[[module ListPages range="." limit="1"]]', "%%content%%", "[[/module]]"].join("\n"),
      {
        page: pageContext,
        dataProvider: {
          fetchListPages: async () => {
            calls.push("list-pages");
            return {
              pages: [{ ...pageData(), content: "[[include generated-users]]" }],
              totalCount: 1,
              site: siteContext(),
            };
          },
          fetchInclude: async ({ page }) => {
            calls.push(`include:${page}`);
            if (page === "generated-users") {
              return [
                '[[module ListUsers users="."]]',
                "[[html]]generated user block[[/html]]",
                "[[include generated-tags]]",
                "[[/module]]",
              ].join("\n");
            }
            if (page === "generated-tags") return "[[module TagCloud]]";
            return null;
          },
          fetchListUsers: async () => {
            calls.push("list-users");
            return { user: { number: 1, title: "Alice", name: "alice" } };
          },
          fetchTagCloud: async () => {
            calls.push("tag-cloud");
            return {
              status: "ok",
              tags: [{ tag: "docs", weight: 1 }],
              category: null,
            };
          },
        },
      },
    );

    expect(calls).toEqual([
      "list-pages",
      "include:generated-users",
      "include:generated-tags",
      "list-users",
      "tag-cloud",
    ]);
    expect(document.dependencies.map((item) => item.location.page)).toEqual([
      "generated-users",
      "generated-tags",
    ]);
    expect(document.ast["html-blocks"]).toEqual(["generated user block"]);
    expect(JSON.stringify(document.ast)).not.toContain('"element":"module"');
  });

  it("merges diagnostics emitted while parsing an additional pass", async () => {
    const document = await processWikitext(
      '[[module ListPages range="." limit="1"]]\n%%content%%\n[[/module]]',
      {
        page: pageContext,
        dataProvider: {
          fetchListPages: async () => ({
            pages: [{ ...pageData(), content: "[[include generated-users]]" }],
            totalCount: 1,
            site: siteContext(),
          }),
          fetchInclude: async () =>
            '[[module ListUsers users="."]]\n[[code]]generated unclosed\n[[/module]]',
          fetchListUsers: async () => ({
            user: { number: 1, title: "Alice", name: "alice" },
          }),
        },
      },
    );

    expect(document.diagnostics.some((item) => item.code === "unclosed-block")).toBe(true);
  });

  it("stops without a limit diagnostic when a generated module has no provider", async () => {
    const document = await processWikitext('[[module ListUsers users="."]]x[[/module]]', {
      page: pageContext,
    });

    expect(JSON.stringify(document.ast)).toContain('"module":"list-users"');
    expect(document.diagnostics.some((item) => item.code === "module-resolution-limit")).toBe(
      false,
    );
  });

  it("keeps the initial IfTags resolution without data providers", async () => {
    const document = await processWikitext(
      "[[iftags +component]]visible[[else]]hidden[[/iftags]]",
      { page: pageContext },
    );

    expect(JSON.stringify(document.ast)).toContain("visible");
    expect(JSON.stringify(document.ast)).not.toContain('"element":"if-tags"');
  });

  it("stops self-generating modules after five passes with a diagnostic", async () => {
    let calls = 0;
    const generated = '[[module ListPages range="." limit="1"]]\n%%content%%\n[[/module]]';
    const document = await processWikitext(generated, {
      page: pageContext,
      dataProvider: {
        fetchListPages: async () => {
          calls++;
          return {
            pages: [{ ...pageData(), content: "[[include generated-loop]]" }],
            totalCount: 1,
            site: siteContext(),
          };
        },
        fetchInclude: async () => generated,
      },
    });

    expect(calls).toBe(5);
    expect(JSON.stringify(document.ast)).toContain('"module":"list-pages"');
    expect(document.diagnostics.some((item) => item.code === "module-resolution-limit")).toBe(true);
  });

  it("reports an include expansion limit", async () => {
    const document = await processWikitext("[[include a]]", {
      page: pageContext,
      includeMaxIterations: 1,
      dataProvider: {
        fetchInclude: async ({ page }) => `[[include ${page === "a" ? "b" : "a"}]]`,
      },
    });

    expect(document.diagnostics.some((item) => item.code === "include-resolution-limit")).toBe(
      true,
    );
  });

  it("reports an include expansion length limit", async () => {
    const document = await processWikitext("[[include a]]", {
      page: pageContext,
      includeMaxLength: 100,
      dataProvider: {
        fetchInclude: async ({ page }) => `[[include ${page === "a" ? "b" : "a"}]]\n`.repeat(4),
      },
    });

    expect(document.diagnostics.some((item) => item.code === "include-expansion-limit")).toBe(true);
  });

  it("renders a current-page include introduced by an included page as literal source", async () => {
    const calls: string[] = [];
    const document = await processWikitext("[[include :www:component:inc-loop-base |l=_]]", {
      page: {
        fullName: "component:inc-loop",
        unixName: "inc-loop",
        site: "www",
        tags: [],
      },
      dataProvider: {
        fetchInclude: async ({ page }) => {
          calls.push(page);
          if (page === "component:inc-loop-base") {
            return "[[include :www:component:inc-loop |l=_]]";
          }
          return null;
        },
      },
    });
    const rendered = await renderWikitext(document);

    expect(calls).toEqual(["component:inc-loop-base"]);
    expect(document.dependencies.map((item) => item.location.page)).toEqual([
      "component:inc-loop-base",
    ]);
    expect(rendered.html).toContain("<p>[[include :www:component:inc-loop |l=_]]</p>");
    expect(rendered.html).not.toContain("does not exist");
    expect(document.diagnostics.some((item) => item.code === "include-resolution-limit")).toBe(
      false,
    );
  });

  it("keeps a genuinely missing non-self include as an error block", async () => {
    const document = await processWikitext("[[include missing-page]]", {
      page: pageContext,
      dataProvider: { fetchInclude: async () => null },
    });
    const rendered = await renderWikitext(document);

    expect(rendered.html).toContain('Page to be included "missing-page" cannot be found!');
    expect(rendered.html).not.toContain("[[include missing-page]]");
  });

  it("matches self includes by fullName or unixName only on the same site", async () => {
    const selfCases = [
      "[[include COMPONENT:INC-LOOP]]",
      "[[include INC-LOOP]]",
      "[[include :WWW:COMPONENT:INC-LOOP]]",
    ];

    for (const source of selfCases) {
      let calls = 0;
      const document = await processWikitext(source, {
        page: {
          fullName: "component:inc-loop",
          unixName: "inc-loop",
          site: "www",
          tags: [],
        },
        dataProvider: {
          fetchInclude: async () => {
            calls++;
            return "unexpected";
          },
        },
      });

      expect(calls).toBe(0);
      expect(getAllText(document.ast.elements)).toContain(source);
    }

    for (const page of [
      { fullName: "component:inc-loop", unixName: "inc-loop", site: "www", tags: [] },
      { fullName: "component:inc-loop", unixName: "inc-loop", tags: [] },
    ]) {
      const document = await processWikitext("[[include :other:component:inc-loop]]", {
        page,
        dataProvider: { fetchInclude: async () => "external" },
      });
      expect(getAllText(document.ast.elements)).toContain("external");
    }
  });

  it("literalizes only protected line-start self includes without marker collisions", async () => {
    const source = [
      "before",
      "prefix [[include wdpr-deferred-include-0]]",
      "prefix [[include component:inc-loop]]",
      "[[include component:inc-loop |value=one]]",
      "[[include component:inc-loop |value=two]]",
      "after",
    ].join("\n");
    const document = await processWikitext(source, {
      page: { fullName: "component:inc-loop", unixName: "inc-loop", tags: [] },
      dataProvider: { fetchInclude: async () => null },
    });
    const rendered = await renderWikitext(document);

    expect(rendered.html).toContain("before");
    expect(rendered.html).toContain("prefix [[include wdpr-deferred-include-0]]");
    expect(rendered.html).toContain("prefix [[include component:inc-loop]]");
    expect(rendered.html).toContain("[[include component:inc-loop |value=one]]");
    expect(rendered.html).toContain("[[include component:inc-loop |value=two]]");
    expect(rendered.html).toContain("after");
    expect(rendered.html).not.toContain("does not exist");
  });

  it("preserves paragraph boundaries around a deferred self include", async () => {
    const document = await processWikitext(
      ["before", "[[include component:inc-loop]]", "after"].join("\n"),
      {
        page: { fullName: "component:inc-loop", unixName: "inc-loop", tags: [] },
        dataProvider: { fetchInclude: async () => null },
      },
    );

    const firstThree = document.ast.elements.slice(0, 3);
    expect(
      firstThree.map((element) =>
        element.element === "container" ? element.data.type : element.element,
      ),
    ).toEqual(["paragraph", "paragraph", "paragraph"]);
    expect(getAllText(firstThree)).toContain("before[[include component:inc-loop]]after");
  });

  it("does not leak deferred include markers into opaque parser regions", async () => {
    const selfInclude = "[[include component:inc-loop]]";
    const document = await processWikitext(
      [
        "[[code]]",
        selfInclude,
        "[[/code]]",
        `[[html]]${selfInclude}[[/html]]`,
        `[[footnote]]${selfInclude}[[/footnote]]`,
      ].join("\n"),
      {
        page: { fullName: "component:inc-loop", unixName: "inc-loop", tags: [] },
        dataProvider: { fetchInclude: async () => null },
      },
    );

    expect(document.ast["code-blocks"]?.[0]?.contents).toContain(selfInclude);
    expect(document.ast["html-blocks"]).toEqual([selfInclude]);
    expect(getAllText(document.ast.footnotes.flat())).toContain(selfInclude);
    expect(JSON.stringify(document.ast)).not.toContain("wdpr-deferred-include-");
  });

  it("keeps finite ListPages and ListUsers inc-loops working in the high-level pipeline", async () => {
    const fixtureFetcher = createFixturePageFetcher("include-pages");
    const fetchInclude = async (pageRef: { site: string | null; page: string }) =>
      fixtureFetcher(pageRef);
    const commonPage = { fullName: "docs:pipeline", unixName: "pipeline", site: "www", tags: [] };

    const listPages = await processWikitext(
      [
        '[[module ListPages range="." limit="1"]]',
        "[[include :www:loop c=__________|p=:www:view]]",
        "|name=%%title%%",
        "|raw=OK]]",
        "[[/module]]",
      ].join("\n"),
      {
        page: commonPage,
        dataProvider: {
          fetchInclude,
          fetchListPages: async () => ({
            pages: [pageData("Page")],
            totalCount: 1,
            site: siteContext(),
          }),
        },
      },
    );
    expect(getAllText(listPages.ast.elements)).toContain("TARGET raw=OK");

    const listUsers = await processWikitext(
      [
        '[[module ListUsers users="."]]',
        "[[include :www:loop c=__________|p=:www:view]]",
        "|name=%%title%%#%%number%%",
        "|raw=OK]]",
        "[[/module]]",
      ].join("\n"),
      {
        page: commonPage,
        dataProvider: {
          fetchInclude,
          fetchListUsers: async () => ({
            user: { number: -1, title: "staff", name: "staff" },
          }),
        },
      },
    );
    expect(getAllText(listUsers.ast.elements)).toContain("TARGET raw=OK");
  });

  it("keeps multiline module source passed through a ListUsers inc-loop", async () => {
    const fixtureFetcher = createFixturePageFetcher("include-pages");
    const document = await processWikitext(
      [
        '[[module ListUsers users="."]]',
        "Pages:",
        "[[include :www:loop c=__________|p=:www:content]]",
        '|content=[[module ListPages category="*" created_by="%%name%%"{$g}]',
        "* %%title_linked{$p}% [[size 80%{$g}](%%fullname{$p}%)[[/size{$g}]",
        "[[/module{$g}]|g=]|p=%]]",
        "[[/module]]",
      ].join("\n"),
      {
        page: { fullName: "docs:pipeline", unixName: "pipeline", site: "www", tags: [] },
        dataProvider: {
          fetchInclude: async (pageRef) => fixtureFetcher(pageRef),
          fetchListUsers: async () => ({
            user: { number: 70, title: "Account Name", name: "account-name" },
          }),
          fetchListPages: async () => ({
            pages: [pageData("Generated")],
            totalCount: 1,
            site: siteContext(),
          }),
        },
      },
    );
    const rendered = await renderWikitext(document);

    expect(rendered.html).toContain("Generated");
    expect(rendered.html).toContain("(generated)");
    expect(rendered.html).not.toContain("%%");
    expect(rendered.html).not.toContain("[[/module]]");
  });
});

function countElements(elements: Element[], name: Element["element"]): number {
  return collectElements(elements, name).length;
}

function collectElements(elements: Element[], name: Element["element"]): Element[] {
  const found: Element[] = [];
  for (const element of elements) {
    if (element.element === name) found.push(element);
    if (element.element === "container")
      found.push(...collectElements(element.data.elements, name));
  }
  return found;
}

describe("processWikitext category templates", () => {
  const templateData = (source: string): CategoryTemplateData => ({
    source,
    page: {
      ...pageData("Pipeline"),
      name: "pipeline",
      category: "docs",
      fullname: "docs:pipeline",
    },
    site: siteContext(),
  });

  it("assembles the category template before include expansion", async () => {
    const refs: PageRef[] = [];
    const document = await processWikitext("Page body", {
      page: pageContext,
      dataProvider: {
        fetchCategoryTemplate: async (ref) => {
          refs.push(ref);
          return templateData(
            "+ %%title%%\n%%content%%\n[[include footer]]\n=====\n[[form]]\n[[/form]]",
          );
        },
        fetchInclude: async (ref) => (ref.page === "footer" ? "Footer of %%fullname%%" : null),
      },
    });

    expect(refs).toEqual([{ site: null, page: "docs:_template" }]);
    expect(document.categoryTemplate).toEqual({
      ref: { site: null, page: "docs:_template" },
      applied: true,
      defaultContent: "[[form]]\n[[/form]]",
    });
    const { html } = await renderWikitext(document);
    // The include runs after assembly, so its %%fullname%% is not a template variable.
    expect(html).toBe(
      '<h1 id="toc0"><span>Pipeline</span></h1><p>Page body<br />Footer of %%fullname%%</p>',
    );
  });

  it("calls a provider method with its receiver", async () => {
    class Provider {
      template = "Wrapped %%content%%";
      async fetchCategoryTemplate() {
        return templateData(this.template);
      }
    }
    const document = await processWikitext("Body", {
      page: pageContext,
      dataProvider: new Provider(),
    });
    expect(document.categoryTemplate?.applied).toBe(true);
    expect(getAllText(document.ast.elements)).toBe("Wrapped Body");
  });

  it("reports a missing or failing template without changing the page", async () => {
    for (const fetchCategoryTemplate of [
      async () => null,
      async () => Promise.reject(new Error("down")),
    ]) {
      const document = await processWikitext("Page body", {
        page: pageContext,
        dataProvider: { fetchCategoryTemplate },
      });
      expect(document.categoryTemplate).toEqual({
        ref: { site: null, page: "docs:_template" },
        applied: false,
        defaultContent: null,
      });
      expect(getAllText(document.ast.elements)).toBe("Page body");
    }
  });

  it("skips hidden pages and non-page contexts", async () => {
    let calls = 0;
    const dataProvider = {
      fetchCategoryTemplate: async () => {
        calls++;
        return templateData("Wrapped %%content%%");
      },
    };
    const hidden = await processWikitext("Body", {
      page: { fullName: "docs:_draft", tags: [] },
      dataProvider,
    });
    const post = await processWikitext("Body", {
      page: pageContext,
      settings: createSettings("forum-post"),
      dataProvider,
    });

    expect(calls).toBe(0);
    expect(hidden.categoryTemplate).toBeUndefined();
    expect(post.categoryTemplate).toBeUndefined();
    expect(getAllText(post.ast.elements)).toBe("Body");
  });

  it("renders ==== as text on a template page", async () => {
    const source = "%%content%%\n====\n[[form]]";
    const template = await processWikitext(source, {
      page: { fullName: "docs:_template", tags: [] },
    });
    const page = await processWikitext(source, { page: pageContext });

    expect(collectElements(template.ast.elements, "content-separator")).toHaveLength(0);
    expect(getAllText(template.ast.elements)).toContain("====");
    expect(collectElements(page.ast.elements, "content-separator")).toHaveLength(1);
  });

  it("keeps the page source when the assembled source is too long", async () => {
    const document = await processWikitext("x".repeat(30), {
      page: pageContext,
      includeMaxLength: 50,
      dataProvider: {
        fetchCategoryTemplate: async () => templateData("%%content%%\n%%content%%"),
      },
    });

    expect(document.categoryTemplate?.applied).toBe(false);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "category-template-length-limit",
    );
    expect(getAllText(document.ast.elements)).toBe("x".repeat(30));
  });
});
