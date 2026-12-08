import { describe, expect, it } from "bun:test";
import { parse } from "@wdprlib/parser";

describe("records keyed by user-written names", () => {
  it("keeps include variables named like inherited object properties", () => {
    const [include] = parse("[[include p | __proto__=x | constructor=y]]").ast.elements;
    expect(include).toMatchObject({ element: "include" });
    const variables = (include as { data: { variables: Record<string, string> } }).data.variables;
    expect(Object.entries(variables)).toEqual([
      ["__proto__", "x"],
      ["constructor", "y"],
    ]);
  });

  it.each([
    ['[[module Join class="x"]]', (ast: any) => ast.elements[0].data.attributes],
    [
      '[[module ListUsers users="." class="x"]]\n%%title%%\n[[/module]]',
      (ast: any) => ast.elements[0].data.attributes,
    ],
    [
      '[[a href="/p" class="x"]]t[[/a]]',
      (ast: any) => ast.elements[0].data.elements[0].data.attributes,
    ],
  ])("builds attribute maps without inherited properties: %s", (source, pick) => {
    const attributes = pick(parse(source).ast);
    expect(attributes.class).toBe("x");
    expect("constructor" in attributes).toBe(false);
  });
});
