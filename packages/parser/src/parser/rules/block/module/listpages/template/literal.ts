import { stripOdateMarkers } from "./odate";

/** Protect text before secondary include expansion and wikitext parsing. */
export function literalWikitext(rawValue: string): string {
  // Entity-encoded markers would decode back into a date placeholder.
  const value = stripOdateMarkers(rawValue);
  if (value === "") return "";
  // Encode delimiters and newlines too: a value cannot close this raw region.
  return `@<${Array.from(value, (char) => `&#${char.codePointAt(0)};`).join("")}>@`;
}
