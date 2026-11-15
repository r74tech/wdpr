/**
 * Placeholders for unformatted ListPages date variables.
 *
 * Wikidot replaces `%%created_at%%` and friends after the item wikitext is
 * parsed, so the odate span appears even inside `@@...@@` and never breaks the
 * surrounding syntax. The template therefore emits an opaque placeholder made
 * of private-use characters, which the parser keeps as plain text, and
 * {@link resolveOdatePlaceholders} turns it into a date element afterwards.
 *
 * @module
 */

import type { VariableGetter } from "./getters/types";

export const ODATE_PLACEHOLDER_OPEN = "\uE0D0";
export const ODATE_PLACEHOLDER_CLOSE = "\uE0D1";
/** Matches placeholders and captures each Unix timestamp in seconds. Use with `replace`/`split` only. */
export const ODATE_PLACEHOLDER_PATTERN: RegExp = /\uE0D0(-?\d+)\uE0D1/g;
const ODATE_MARKERS = /[\uE0D0\uE0D1]/g;

const ODATE_GETTERS = new WeakSet<VariableGetter>();

/** Placeholder for a Date, or an empty string when the Date is invalid. */
export function createOdatePlaceholder(date: Date): string {
  const time = date.getTime();
  if (!Number.isFinite(time)) return "";
  return `${ODATE_PLACEHOLDER_OPEN}${Math.floor(time / 1000)}${ODATE_PLACEHOLDER_CLOSE}`;
}

/** Remove placeholder markers so page-supplied text cannot become a date. */
export function stripOdateMarkers(value: string): string {
  return value.includes(ODATE_PLACEHOLDER_OPEN) || value.includes(ODATE_PLACEHOLDER_CLOSE)
    ? value.replace(ODATE_MARKERS, "")
    : value;
}

/** Mark a getter whose output is a trusted placeholder. */
export function odateGetter(getter: VariableGetter): VariableGetter {
  ODATE_GETTERS.add(getter);
  return getter;
}

export function isOdateGetter(getter: VariableGetter): boolean {
  return ODATE_GETTERS.has(getter);
}
