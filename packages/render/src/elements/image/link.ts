import type { LinkLocation } from "@wdprlib/ast";
import { escapeAttr } from "../../escape";
import { renderTargetAttributes } from "../link/target";
import { resolveSafeImageLinkHref } from "./link-href";

export function wrapImageLink(imageTag: string, link: LinkLocation | null): string {
  const newTab = typeof link === "string" && link.startsWith("*");
  const destination = newTab ? link.slice(1) : link;
  if (!destination) {
    return imageTag;
  }

  const href = resolveSafeImageLinkHref(destination);
  const attrs = [`href="${escapeAttr(href)}"`];
  renderTargetAttributes(attrs, newTab ? "new-tab" : null);

  return `<a ${attrs.join(" ")}>${imageTag}</a>`;
}
