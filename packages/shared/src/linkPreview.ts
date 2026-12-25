import { isGoogleApp, readableAddress, webLinkHost, webLinkLabel } from "./bareLinkLabel.ts";
import { isPublicWebHost } from "./hostClassification.ts";
import { parseUrl } from "./url.ts";

/** Longer addresses are signed downloads and data in a query, which have nothing to show. */
const LINK_PREVIEW_URL_MAX_LENGTH = 2048;

// These run on every message as it is drawn, so each part is bounded and none can backtrack far.
const MAYBE_LINK = /https?:\/\/|www\./i;
const UNREAD = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|``[^\n]{0,1000}?``|`[^`\n]+`|<!--[\s\S]{0,2000}?-->/g;
const LABELLED_LINK =
  /(!?)\[((?:[^[\]\\]|\\.){0,500})\]\(\s{0,9}<?((?:[^\s()<>]|\([^\s()<>]{0,500}\)){1,2048})>?(?:\s{1,9}["'][^\n]{0,300}?["'])?\s{0,9}\)/g;
const BARE_LINK = /(?<![\w/.@-])(?:https?:\/\/|www\.)[^\s<>[\]"`|]+/gi;

/**
 * The page a preview can be made of, or null: a public http(s) address on its standard port. The
 * server holds to the same rule, and also checks what the name resolves to.
 */
export function previewableUrl(href: string): URL | null {
  if (href.length > LINK_PREVIEW_URL_MAX_LENGTH) return null;
  const url = parseUrl(href);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (url.port !== "" || url.username !== "" || url.password !== "") return null;
  return isPublicWebHost(url.hostname) ? url : null;
}

/** Drops the sentence punctuation GitHub's autolinks leave out of a link. */
function trimBareLink(text: string): string {
  let unopened = text.split(")").length - text.split("(").length;
  let end = text.length;
  for (; end > 0; end -= 1) {
    const last = text[end - 1]!;
    if (last === ")" && unopened > 0) unopened -= 1;
    else if (!/[?!.,:;*_~'’”]/.test(last)) break;
  }
  return text.slice(0, end);
}

/** An address as Markdown reads it: a backslash before punctuation is not part of it. */
const readAddress = (written: string) =>
  written.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/&amp;/g, "&");

interface WrittenLink {
  readonly start: number;
  readonly end: number;
  readonly href: string;
  readonly bare: boolean;
}

/** Blanked rather than removed, so offsets and lines stay the text's own. */
const blank = (text: string) => text.replace(/[^\n]/g, " ");

function writtenLinks(text: string): ReadonlyArray<WrittenLink> {
  const links: Array<WrittenLink> = [];
  const rest = text.replace(
    LABELLED_LINK,
    (match, image: string, _label, href: string, start: number) => {
      const end = start + match.length;
      if (image === "") links.push({ start, end, href: readAddress(href), bare: false });
      return blank(match);
    },
  );
  for (const { 0: match, index: start } of rest.matchAll(BARE_LINK)) {
    const link = trimBareLink(match);
    const href = /^www\./i.test(link) ? `http://${link}` : link;
    links.push({ start, end: start + link.length, href, bare: true });
  }
  return links.sort((a, b) => a.start - b.start);
}

function isOnOwnLine(text: string, { start, end }: WrittenLink): boolean {
  const lineEnd = text.indexOf("\n", end);
  const before = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
  return `${before}${text.slice(end, lineEnd === -1 ? undefined : lineEnd)}`.trim() === "";
}

/**
 * The link a message shows a preview for, or null. It depends on the text alone, so a message has
 * its final height before anything is fetched.
 */
export function messagePreviewUrl(markdown: string): string | null {
  if (!MAYBE_LINK.test(markdown)) return null;
  // A mark is left where something was, so a link beside code is not alone on its line.
  const text = markdown.replace(UNREAD, (match) => `\`${blank(match.slice(1))}`);
  const links = writtenLinks(text);
  const [link] = links;
  // One card under several links would look like it belongs to the last, and a card for each would
  // be a wall. A link inside a sentence has its words already.
  if (link === undefined || links.some((other) => other.href !== link.href)) return null;
  if (!link.bare && !isOnOwnLine(text, link)) return null;
  const url = previewableUrl(link.href);
  // Mail and documents only ever show a stranger the sign-in page.
  return url && !isGoogleApp(url) ? link.href : null;
}

/**
 * The headline many addresses spell out, for the sites that let nobody read the page: news and
 * forums mostly, whose bare address would only repeat the link above the card.
 */
function headlineInAddress(url: URL): string | null {
  for (const segment of url.pathname.split("/").reverse()) {
    const words = readableAddress(segment)
      .replace(/\.\w{2,5}$/, "")
      .split(/[-_+\s]+/)
      .filter((word) => word !== "" && !/^(?=.*\d)[\da-f]{6,}$/i.test(word));
    if (words.length < 4 || words.filter((word) => /^\p{L}+$/u.test(word)).length < 3) continue;
    const headline = words.join(" ");
    return headline.charAt(0).toUpperCase() + headline.slice(1);
  }
  return null;
}

/**
 * A card's title and the line under it. Without a title from the page, a card says what the
 * address spells out, or else only where the link goes: the address itself is in the message.
 */
export function linkPreviewText(
  href: string,
  preview: { readonly title: string | null; readonly byline: string | null } | null,
): { readonly title: string; readonly source: string | null } {
  const url = parseUrl(href);
  if (!url) return { title: href, source: null };
  const host = webLinkHost(url);
  const label = webLinkLabel(url);
  const title = preview?.title ?? (label.startsWith(host) ? headlineInAddress(url) : label);
  if (title === null) return { title: host, source: null };
  // The host stays first and is always the link's own: a page chooses its title, not this.
  return { title, source: preview?.byline ? `${host} · ${preview.byline}` : host };
}
