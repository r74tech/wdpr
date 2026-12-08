import { describe, expect, it } from "bun:test";
import {
  extractDataRequirements,
  parse,
  processWikitext,
  resolveModules,
  type PageData,
  type SiteContext,
} from "@wdprlib/parser";
import { renderToHtml, renderWikitext } from "@wdprlib/render";

// Markup Wikidot emits for an unformatted %%created_at%% of a page created at 1217018961.
const CREATED_SPAN =
  '<span class="odate time_1217018961 format_%25e%20%25b%20%25Y%2C%20%25H%3A%25M%7Cagohover">25 Jul 2008 20:49</span>';
const LABEL = "25 Jul 2008 20:49";
const MARKERS = /[\uE0D0-\uE0D2]/;

function pageData(overrides: Partial<PageData> = {}): PageData {
  return {
    name: "generated",
    category: "_default",
    fullname: "generated",
    title: "Generated",
    createdAt: new Date(1217018961 * 1000),
    updatedAt: new Date(1743596247 * 1000),
    commentedAt: new Date(1794698045 * 1000),
    tags: [],
    hiddenTags: [],
    children: 0,
    comments: 0,
    size: 0,
    rating: 0,
    ratingVotes: 0,
    revisions: 1,
    ...overrides,
  };
}

const site: SiteContext = { name: "test", title: "Test", domain: "test.example" };

function listPages(template: string): string {
  return `[[module ListPages separate="no" wrapper="no"]]\n${template}\n[[/module]]`;
}

async function renderSync(source: string, page: PageData): Promise<string> {
  const ast = parse(source).ast;
  const resolved = await resolveModules(
    ast,
    { fetchListPages: async () => ({ pages: [page], totalCount: 1, site }) },
    { ...extractDataRequirements(ast), parse },
  );
  return renderToHtml(resolved);
}

async function renderAsync(source: string, page: PageData): Promise<string> {
  const document = await processWikitext(source, {
    page: { fullName: "start", tags: [] },
    dataProvider: { fetchListPages: async () => ({ pages: [page], totalCount: 1, site }) },
  });
  return (await renderWikitext(document)).html;
}

describe.each([
  ["resolveModules", renderSync],
  ["processWikitext", renderAsync],
])("unformatted ListPages dates via %s", (_, render) => {
  it("renders the odate span Wikidot emits for each date variable", async () => {
    const html = await render(
      listPages("%%created_at%% / %%updated_at%% / %%commented_at%%"),
      pageData(),
    );
    expect(html).toContain(CREATED_SPAN);
    expect(html).toContain('<span class="odate time_1743596247 format_');
    expect(html).toContain('<span class="odate time_1794698045 format_');
    expect(html).not.toMatch(MARKERS);
  });

  it("replaces after parsing, so raw, bold, conditional and footnote text get the span", async () => {
    const html = await render(
      listPages(
        "@@%%created_at%%@@ **%%created_at%%** [[#if 1|%%created_at%%|no]] [[footnote]]%%created_at%%[[/footnote]]",
      ),
      pageData(),
    );
    expect(html.split(CREATED_SPAN)).toHaveLength(5);
    expect(html).toContain(`<span style="white-space: pre-wrap;">${CREATED_SPAN}</span>`);
    expect(html).toContain(`<strong>${CREATED_SPAN}</strong>`);
    expect(html).not.toContain("[[#if");
    expect(html).not.toMatch(/\bno\b/);
    expect(html).not.toMatch(MARKERS);
  });

  it("uses the visible label where a value cannot hold an element", async () => {
    const html = await render(
      listPages(
        '[[span title="%%created_at%%"]]X[[/span]] [https://example.com/?at=%%created_at%% go]',
      ),
      pageData(),
    );
    expect(html).toContain(`<span title="${LABEL}">X</span>`);
    expect(html).toContain(">go</a>");
    expect(html).not.toContain("odate");
    expect(html).not.toMatch(MARKERS);
  });

  it("keeps an explicit format verbatim in the odate span, as Wikidot does", async () => {
    const html = await render(
      listPages(
        "%%created_at|%Y.%m.%e%% %%created_at|%Y|agohover%% %%updated_at|%B %d, %Y%% %%created_at|%% @@%%created_at|%Y%%@@ %%created_at|**]]%%",
      ),
      pageData(),
    );
    expect(html).toContain(
      `<span class="odate time_1217018961 format_%25Y.%25m.%25e">${LABEL}</span>`,
    );
    expect(html).toContain(
      `<span class="odate time_1217018961 format_%25Y%7Cagohover">${LABEL}</span>`,
    );
    expect(html).toContain(
      '<span class="odate time_1743596247 format_%25B%20%25d%2C%20%25Y">02 Apr 2025 12:17</span>',
    );
    expect(html).toContain(`<span class="odate time_1217018961">${LABEL}</span>`);
    expect(html).toContain(
      `<span style="white-space: pre-wrap;"><span class="odate time_1217018961 format_%25Y">${LABEL}</span></span>`,
    );
    expect(html).toContain('class="odate time_1217018961 format_**%5D%5D"');
    expect(html).not.toMatch(MARKERS);
  });

  it("applies an explicit format where a value cannot hold an element", async () => {
    const html = await render(
      listPages(
        '[https://example.com/?day=%%created_at|%Y-%m-%d%% go] [[span title="%%created_at|%Y|agohover%%"]]X[[/span]]',
      ),
      pageData({ createdAt: new Date(2008, 6, 25, 12) }),
    );
    expect(html).toContain('href="https://example.com/?day=2008-07-25"');
    expect(html).toContain('<span title="2008">X</span>');
    expect(html).not.toMatch(MARKERS);
  });

  it("does not turn placeholder characters in page data into dates", async () => {
    const forged = "\uE0D0123\uE0D1";
    const html = await render(
      listPages("%%title%% %%summary%%"),
      pageData({ title: forged, firstParagraph: forged }),
    );
    expect(html).not.toContain("odate");
    expect(html).toContain('<p>123 <span style="white-space: pre-wrap;">123</span></p>');
    expect(html).not.toMatch(MARKERS);
  });

  it("leaves an absent comment date empty", async () => {
    const html = await render(
      listPages("[%%commented_at%%]"),
      pageData({ commentedAt: undefined }),
    );
    expect(html).toContain("[]");
  });
});
