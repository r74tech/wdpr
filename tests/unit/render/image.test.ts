import { describe, expect, it } from "bun:test";
import type { ImageData, SyntaxTree } from "@wdprlib/ast";
import { parse } from "@wdprlib/parser";
import { renderToHtml } from "@wdprlib/render";

function renderImage(attributes: Record<string, string>): string {
  const data: ImageData = {
    source: { type: "url", data: "https://example.com/art.jpg" },
    link: null,
    alignment: null,
    attributes,
  };
  const tree: SyntaxTree = { elements: [{ element: "image", data }] };
  return renderToHtml(tree);
}

describe("renderImage: links", () => {
  it.each([
    ["*https://example.com", "https://example.com"],
    ["*some-page", "/some-page"],
    ["*#section", "#section"],
  ])("opens %s in a new tab", (link, href) => {
    const html = renderToHtml(parse(`[[image https://example.com/img link="${link}"]]`).ast);
    expect(html).toContain(`<a href="${href}" target="_blank" rel="noopener noreferrer"><img `);
  });

  it("keeps an asterisk inside a URL without changing the target", () => {
    const html = renderToHtml(
      parse('[[image https://example.com/img link="https://example.com/a*b"]]').ast,
    );
    expect(html).toContain('<a href="https://example.com/a*b"><img ');
  });
});

describe("renderImage: size", () => {
  it("converts supported presets to display widths", () => {
    for (const [size, width] of [
      ["square", "75"],
      ["thumbnail", "100"],
      ["small", "240"],
      ["medium", "500"],
      ["medium640", "640"],
      ["large", "1024"],
    ]) {
      const html = renderImage({ size });
      expect(html).toContain(`width="${width}"`);
      expect(html).not.toContain("size=");
      expect(html).toContain('src="https://example.com/art.jpg"');
    }
  });

  it("keeps an explicit width instead of the size preset", () => {
    const html = renderImage({ size: "medium", width: "320" });

    expect(html).toContain('width="320"');
    expect(html).not.toContain('width="500"');
    expect(html).not.toContain("size=");
  });

  it("drops unsupported size values", () => {
    for (const size of ["original", "unknown", "", "中"]) {
      const html = renderImage({ size });
      expect(html).not.toContain("size=");
      expect(html).not.toContain("width=");
    }
  });
});
