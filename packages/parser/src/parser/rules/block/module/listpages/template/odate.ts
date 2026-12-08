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
const ODATE_PLACEHOLDER_SEPARATOR = "\uE0D2";
/**
 * Matches placeholders, capturing the Unix timestamp in seconds and, when the
 * variable had `|format`, the UTF-8 hex of that format. Use with `replace`/`matchAll` only.
 */
export const ODATE_PLACEHOLDER_PATTERN: RegExp =
  /\uE0D0(-?\d+)(?:\uE0D2((?:[0-9a-f]{2})*))?\uE0D1/g;
const ODATE_MARKERS = /[\uE0D0-\uE0D2]/g;

const ODATE_GETTERS = new WeakSet<VariableGetter>();

/**
 * Placeholder for a Date, or an empty string when the Date is invalid.
 *
 * The format is hex-encoded so wikitext inside it (`**`, `]]`) survives re-parsing.
 * Omit it for the Wikidot default format.
 */
export function createOdatePlaceholder(date: Date, format?: string): string {
  const time = date.getTime();
  if (!Number.isFinite(time)) return "";
  const encodedFormat =
    format === undefined
      ? ""
      : ODATE_PLACEHOLDER_SEPARATOR +
        Array.from(new TextEncoder().encode(format), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
  return `${ODATE_PLACEHOLDER_OPEN}${Math.floor(time / 1000)}${encodedFormat}${ODATE_PLACEHOLDER_CLOSE}`;
}

/** Decode the format captured by {@link ODATE_PLACEHOLDER_PATTERN}. */
export function decodeOdateFormat(hex: string): string {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return new TextDecoder().decode(bytes);
}

/** Remove placeholder markers so page-supplied text cannot become a date. */
export function stripOdateMarkers(value: string): string {
  return value.replace(ODATE_MARKERS, "");
}

/** Mark a getter whose output is a trusted placeholder. */
export function odateGetter(getter: VariableGetter): VariableGetter {
  ODATE_GETTERS.add(getter);
  return getter;
}

export function isOdateGetter(getter: VariableGetter): boolean {
  return ODATE_GETTERS.has(getter);
}
