import { parseUrl } from "./url.ts";

const GITHUB_ISSUE_KINDS = new Set(["pull", "issues", "discussions"]);

function comparableUrlText(value: string): string {
  let text = value.trim().replace(/^https?:\/\//i, "");
  try {
    text = decodeURI(text);
  } catch {}
  return text.replace(/(?<!\/)\/+$/, "");
}

function googleLabel(host: string, pathname: string): string | null {
  switch (host) {
    case "mail.google.com":
      return "Gmail";
    case "drive.google.com":
      return "Google Drive";
    case "calendar.google.com":
      return "Google Calendar";
    case "meet.google.com":
      return "Google Meet";
    case "docs.google.com":
      if (pathname.startsWith("/spreadsheets")) return "Google Sheets";
      if (pathname.startsWith("/presentation")) return "Google Slides";
      if (pathname.startsWith("/forms")) return "Google Forms";
      return "Google Docs";
    default:
      return null;
  }
}

function githubLabel(pathname: string): string {
  const [owner, repo, kind, number] = pathname.split("/").filter(Boolean);
  if (!owner) return "GitHub";
  if (!repo) return `GitHub ${owner}`;
  if (kind && GITHUB_ISSUE_KINDS.has(kind) && number && /^\d+$/.test(number)) {
    return `${owner}/${repo}#${number}`;
  }
  return `GitHub ${owner}/${repo}`;
}

/** Longer addresses are cut, so one never takes more than a line of a phone's bubble. */
const ADDRESS_MAX_LENGTH = 44;

/** The host as people say it, with its port. */
export function webLinkHost(url: URL): string {
  return url.host.toLowerCase().replace(/^www\./, "");
}

/** Google's apps open on a sign-in page for anyone but their owner. */
export const isGoogleApp = (url: URL): boolean =>
  googleLabel(webLinkHost(url), url.pathname) !== null;

/** Part of an address with its escapes read, less the characters that turn the text around them. */
export function readableAddress(part: string): string {
  let text = part;
  try {
    text = decodeURI(part);
  } catch {}
  return text.replace(/[\p{Cc}\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "");
}

/** The address without its scheme and tracking: a query counts only when the path says too little. */
function shortAddress(host: string, url: URL): string {
  const needsQuery = url.pathname.split("/").filter(Boolean).length <= 1;
  const path = readableAddress(needsQuery ? `${url.pathname}${url.search}` : url.pathname);
  const address = [...`${host}${path}`.replace(/(?<!\/)\/+$/, "")];
  return address.length <= ADDRESS_MAX_LENGTH
    ? address.join("")
    : `${address.slice(0, ADDRESS_MAX_LENGTH - 1).join("")}…`;
}

/** What to call a link nobody wrote a label for: a known app's name, or its address. */
export function webLinkLabel(url: URL): string {
  const host = webLinkHost(url);
  if (host === "github.com") return githubLabel(url.pathname);
  return googleLabel(host, url.pathname) ?? shortAddress(host, url);
}

/**
 * A label for a link whose visible text is its own http(s) URL, or null when the link has a
 * written label worth keeping.
 */
export function bareUrlLinkLabel(text: string, href: string): string | null {
  if (href.length > 4096) return null;
  const url = parseUrl(href);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  if (comparableUrlText(text) !== comparableUrlText(href)) return null;
  return webLinkLabel(url);
}
