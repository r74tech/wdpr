import { describe, expect, it } from "bun:test";
import {
  assembleCategoryTemplate,
  definePageData,
  getCategoryTemplateRef,
  isCategoryTemplatePage,
  splitCategoryTemplate,
  type CategoryTemplateVariables,
} from "@wdprlib/parser";

function variables(): CategoryTemplateVariables {
  return {
    page: definePageData({
      fullname: "band:queen",
      title: "Queen",
      createdAt: new Date("2011-11-12T14:59:40Z"),
      updatedAt: new Date("2019-02-10T05:26:03Z"),
      tags: ["rock", "uk"],
      content: "ignored",
    }),
    site: { name: "vineyard", title: "Vineyard", domain: "vineyard.wikidot.com" },
  };
}

function assemble(source: string, template: string, maxLength?: number) {
  return assembleCategoryTemplate(source, template, variables(), { maxLength });
}

describe("getCategoryTemplateRef", () => {
  it.each([
    [{ fullName: "band:queen", unixName: "queen" }, "band:_template"],
    [{ fullName: "start" }, "_template"],
    [{ fullName: "_default:start" }, "_template"],
  ])("takes the category from fullName (%o)", (page, expected) => {
    expect(getCategoryTemplateRef({ ...page, tags: [] })).toEqual({ site: null, page: expected });
  });

  it.each(["band:_template", "_template", "band:_draft", "_hidden:page"])(
    "returns null for the hidden page %s",
    (fullName) => {
      expect(getCategoryTemplateRef({ fullName, tags: [] })).toBeNull();
    },
  );

  it("detects template pages", () => {
    expect(isCategoryTemplatePage({ fullName: "band:_template", tags: [] })).toBe(true);
    expect(isCategoryTemplatePage({ fullName: "_template", tags: [] })).toBe(true);
    expect(isCategoryTemplatePage({ fullName: "band:queen", tags: [] })).toBe(false);
  });
});

describe("splitCategoryTemplate", () => {
  it("splits at the first ==== line", () => {
    expect(splitCategoryTemplate("\nhead\n%%content%%\n\n=====\n[[form]]\n====\nmore")).toEqual({
      body: "head\n%%content%%",
      defaultContent: "[[form]]\n====\nmore",
    });
  });

  it("keeps the whole template, untrimmed, without a separator", () => {
    expect(splitCategoryTemplate(" a\n==== ")).toEqual({
      body: " a\n==== ",
      defaultContent: null,
    });
  });

  it("drops the CRLF after the separator", () => {
    expect(splitCategoryTemplate("a\n====\r\nDefault").defaultContent).toBe("Default");
  });
});

describe("assembleCategoryTemplate", () => {
  it("wraps the trimmed page source", () => {
    const result = assemble("\n\nbody\n\n", "+ Header\n%%content%%\n----\nfooter");
    expect(result).toMatchObject({
      applied: true,
      source: "+ Header\nbody\n----\nfooter",
      reachedMaxLength: false,
    });
  });

  it("does not apply a template without %%content%%", () => {
    const result = assemble("body", "%%title%%\n====\n[[form]]\n[[/form]]");
    expect(result).toEqual({
      applied: false,
      source: "body",
      body: "%%title%%",
      defaultContent: "[[form]]\n[[/form]]",
      reachedMaxLength: false,
    });
  });

  it("applies when %%content%% only appears below the separator, as Wikidot does", () => {
    expect(assemble("body", "top\n====\n%%content%%")).toMatchObject({
      applied: true,
      source: "top",
    });
  });

  it("finds %%content%% after a stray %%", () => {
    expect(assemble("BODY", "100%%\n\n%%content%%").source).toBe("100%%\n\nBODY");
    expect(assemble("BODY", "%%%%by%%content%%").source).toBe("%%%%byBODY");
  });

  it("fills numbered sections split before trimming", () => {
    const source = "side\n====\nmain\n==== \nstill main\n=====\nlast";
    const template =
      "[[div]]\n%%content{1}%%\n[[/div]]\n%%content{2}%%|%%content{3}%%|%%content{9}%%";
    expect(assemble(source, template).source).toBe(
      "[[div]]\nside\n[[/div]]\nmain\n==== \nstill main|last|",
    );
  });

  it("keeps an escaped trailing ==== line in a numbered section", () => {
    // Splitting happens before trimming, so the escaped line stays in section 1.
    expect(assemble("A\n==== ", "[[code]]\n%%content{1}%%\n[[/code]]").source).toBe(
      "[[code]]\nA\n====\n[[/code]]",
    );
  });

  it("replaces page variables with the current page's values", () => {
    const template = [
      "[[module CSS]]\nspan.%%name%% { color: red; }\n[[/module]]",
      "%%title_linked%% in %%category%% (%%fullname%%)",
      "%%created_at|%Y-%m-%d%% %%tags%% %%link%% %%unknown%%",
      "%%content%%",
    ].join("\n");
    expect(assemble("%%title%% stays", template).source).toBe(
      [
        "[[module CSS]]\nspan.queen { color: red; }\n[[/module]]",
        "[[[band:queen | Queen]]] in band (band:queen)",
        "2011-11-12 rock uk https://vineyard.wikidot.com/band:queen ",
        "%%title%% stays",
      ].join("\n"),
    );
  });

  it("keeps list module bodies for their own items", () => {
    const template = [
      '[[module listpages category="band"]]',
      "%%title%% %%content%%",
      "[[/module]]",
      '[[module ListUsers users="."]]\n%%name%%\n[[/module]]',
      "%%title%%: %%content%%",
    ].join("\n");
    expect(assemble("BODY", template).source).toBe(
      [
        '[[module listpages category="band"]]',
        "%%title%% %%content%%",
        "[[/module]]",
        '[[module ListUsers users="."]]\n%%name%%\n[[/module]]',
        "Queen: BODY",
      ].join("\n"),
    );
  });

  it("ignores %%content%% that only appears inside a list module", () => {
    expect(assemble("BODY", "[[module ListPages]]\n%%content%%\n[[/module]]").applied).toBe(false);
  });

  it("does not protect a list module that contains another module", () => {
    const template = "[[module ListPages]]\n[[module Rate]]\n%%title%%\n[[/module]]\n%%content%%";
    expect(assemble("BODY", template).source).toBe(
      "[[module ListPages]]\n[[module Rate]]\nQueen\n[[/module]]\nBODY",
    );
  });

  it("removes brackets from the title, as Wikidot does", () => {
    const vars = variables();
    vars.page.title = "Guide [draft]";
    expect(assembleCategoryTemplate("B", "%%title_linked%% %%content%%", vars).source).toBe(
      "[[[band:queen | Guide draft]]] B",
    );
  });

  it("trims like PHP, keeping full-width space indentation", () => {
    expect(assemble("\u3000本文\n====\n\u3000節", "%%content%%|%%content{2}%%").source).toBe(
      "\u3000本文\n====\n\u3000節|\u3000節",
    );
  });

  it("rejects an invalid maxLength", () => {
    expect(() => assemble("B", "%%content%%", Number.NaN)).toThrow(RangeError);
  });

  it("keeps the page source when the assembled source exceeds maxLength", () => {
    const result = assemble("x".repeat(40), "%%content%%\n%%content%%\n%%content%%", 100);
    expect(result).toMatchObject({
      applied: false,
      source: "x".repeat(40),
      reachedMaxLength: true,
    });
    expect(assemble("x".repeat(40), "%%content%%\n%%content%%", 100).applied).toBe(true);
  });
});
