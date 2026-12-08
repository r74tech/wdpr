import { describe, expect, it } from "bun:test";
import { parse } from "@wdprlib/parser";
import { renderToHtml } from "@wdprlib/render";
import { highlight } from "../../../../packages/render/src/libs/highlighter";

describe("highlight with inherited object property names", () => {
  it.each(["__proto__", "constructor", "toString"])("treats %s as an unknown language", (type) => {
    expect(highlight("x", type)).toBeNull();
    const html = renderToHtml(parse(`[[code type="${type}"]]\nx\n[[/code]]`).ast);
    expect(html).toContain("<pre>");
    expect(html).toContain("x");
  });
});
