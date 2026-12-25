import { webLinkHost, webLinkLabel } from "./bareLinkLabel.ts";
import { isPublicWebHost } from "./hostClassification.ts";
import { parseUrl } from "./url.ts";

/** Longer addresses are signed downloads and data in a query, which have nothing to show. */
const LINK_PREVIEW_URL_MAX_LENGTH = 2048;

const MAYBE_LINK = /https?:\/\/|www\./i;
const CODE = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)|`[^`\n]+`/g;
const LABELLED_LINK =
  /(!?)\[((?:[^[\]\\]|\\.)*)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+["'][^\n]*?["'])?\s*\)/g;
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
  let link = text;
  for (;;) {
    const last = link.at(-1);
    if (last === undefined) return link;
    if (/[?!.,:;*_~'’”]/.test(last)) link = link.slice(0, -1);
    else if (last === ")" && link.split(")").length > link.split("(").length) {
      link = link.slice(0, -1);
    } else return link;
  }
}

interface WrittenLink {
  readonly href: string;
  readonly bare: boolean;
  /** Nothing else is written on its line. */
  readonly ownLine: boolean;
}

function writtenLinks(markdown: string): ReadonlyArray<WrittenLink> {
  // Blanked rather than removed, so offsets and lines stay the text's own.
  const blank = (match: string) => match.replace(/[^\n]/g, " ");
  const text = markdown.replace(CODE, (match) =>
    match.replace(/[^\n]/g, (_, index) => (index === 0 ? "`" : " ")),
  );
  const links: Array<WrittenLink & { readonly start: number }> = [];
  const add = (start: number, written: string, href: string, bare: boolean) => {
    const before = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
    const lineEnd = text.indexOf("\n", start);
    const after = text.slice(start + written.length, lineEnd === -1 ? undefined : lineEnd);
    links.push({ start, href, bare, ownLine: before.trim() === "" && after.trim() === "" });
  };
  const rest = text.replace(LABELLED_LINK, (match, image: string, _label, href: string, start) => {
    if (image === "") add(start, match, href, false);
    return blank(match);
  });
  for (const match of rest.matchAll(BARE_LINK)) {
    const link = trimBareLink(match[0]);
    add(match.index, link, /^www\./i.test(link) ? `http://${link}` : link, true);
  }
  return links.sort((a, b) => a.start - b.start);
}

/**
 * The one link a message shows a preview for, or null. It depends on the text alone, so a message
 * has its final height before anything is fetched.
 */
export function messagePreviewUrl(markdown: string, author: "user" | "bot"): string | null {
  if (!MAYBE_LINK.test(markdown)) return null;
  const links = writtenLinks(markdown);
  if (author === "user") {
    return links.find((link) => link.bare && previewableUrl(link.href))?.href ?? null;
  }
  // A link inside a sentence has its words already, and a list of sources would be a wall of cards.
  const [link] = links;
  if (link === undefined || links.some((other) => other.href !== link.href)) return null;
  return (link.bare || link.ownLine) && previewableUrl(link.href) ? link.href : null;
}

/**
 * The headline many addresses spell out, for the sites that let nobody read the page: news and
 * forums mostly, whose bare address would only repeat the link above the card.
 */
function headlineInAddress(url: URL): string | null {
  for (const segment of url.pathname.split("/").reverse()) {
    let text = segment;
    try {
      text = decodeURIComponent(segment);
    } catch {}
    const words = text
      .replace(/\.\w{2,5}$/, "")
      .split(/[-_+\s]+/)
      .filter((word) => word !== "" && !/^(?=.*\d)[\da-f]{6,}$/i.test(word));
    if (words.length < 4 || words.filter((word) => /^\p{L}+$/u.test(word)).length < 3) continue;
    const headline = words.join(" ");
    return headline.charAt(0).toUpperCase() + headline.slice(1);
  }
  return null;
}

/** A preview's two texts, complete even before or without an answer from the page. */
export function linkPreviewText(
  href: string,
  preview: { readonly title: string | null; readonly byline: string | null } | null,
): { readonly title: string; readonly source: string } {
  const url = parseUrl(href);
  if (!url) return { title: preview?.title ?? href, source: href };
  const host = webLinkHost(url);
  const label = webLinkLabel(url);
  const named = !label.startsWith(host);
  return {
    title: preview?.title ?? (named ? null : headlineInAddress(url)) ?? label,
    // The address stays first and is always the link's own: a page chooses its title, not this.
    source: preview?.byline ? `${host} · ${preview.byline}` : host,
  };
}
