/** Rules for the name in front of a machine's Boops Connect domain, such as `peter.getboops.com`. */
import type { ConnectAddressRefusal } from "@t3tools/contracts";

const CUSTOM_ADDRESS_MIN_LENGTH = 3;
const CUSTOM_ADDRESS_MAX_LENGTH = 32;

// Doubled hyphens are out because `xn--` names render as look-alike Unicode.
const LABEL = /^[a-z0-9](?:-?[a-z0-9])*$/;

/** Names the zone uses, or that would read as Boops itself speaking. */
const RESERVED_NAMES = new Set(
  `about abuse accounts account admin administrator alpha api app apps artifacts assets auth beta
  billing blog boop boops bot bots careers cdn changelog checkout clerk clk clkmail cloud community
  connect console contact dashboard demo dev developer developers dns docs domains download downloads
  email events example feedback files forum ftp getboops guest guests help home hostmaster hosting
  id imap images img info install internal invoice invoices jobs legal login logout mail marketplace
  media metrics mobile mx new news nightly noreply ns ns1 ns2 ns3 ns4 oauth official pay payment
  payments ping policy pop portal postmaster preview pricing privacy prod production proxy public
  register relay releases root sales secure security server settings share shop signin signup site
  sites smtp sso staff stage staging static stats status store support system t3 t3code team teams
  terms test testing tunnel tunnels update updates upload uploads verify vpn web webhook webhooks
  webmail webmaster wiki www`.split(/\s+/),
);

/** Names people trust with credentials, refused as a word: `my-apple-id`, but not `pineapple`. */
const PROTECTED_WORDS = new Set(
  `airbnb amex apple appleid aws bitcoin chase claude dhl discord ebay fedex hsbc irs notion okta otp
  phantom slack steam stripe uber ups usps visa wise yahoo zoom`.split(/\s+/),
);

/** Refused anywhere in a name, with hyphens and look-alike digits undone: `paypa1-login`. */
const PROTECTED_PARTS =
  /amazon|anthropic|binance|chatgpt|citibank|cloudflare|coinbase|docusign|dropbox|facebook|github|gitlab|gmail|google|icloud|instagram|linkedin|mastercard|metamask|microsoft|netflix|office365|onedrive|openai|outlook|paypal|revolut|roblox|spotify|telegram|tiktok|twitter|wellsfargo|whatsapp|youtube|boops|fuck|nigger|nigga|faggot|porn/;

const LOOK_ALIKES: Record<string, string> = { "0": "o", "1": "l", "3": "e", "5": "s" };

/** Generated hostnames and deployment stages: `prod-<hash>`, `relay-dev-julius`, `pr-12`. */
const INFRASTRUCTURE = /^(?:prod|relay|dev|pr|stage|staging|preview|canary)-|-[0-9a-f]{16}$/;

export const normalizeCustomAddress = (input: string) => input.trim().toLowerCase();

/** What is wrong with a normalized name on its own; whether it is free is the relay's to say. */
export function customAddressProblem(
  label: string,
): Extract<ConnectAddressRefusal, "format" | "reserved"> | null {
  if (
    label.length < CUSTOM_ADDRESS_MIN_LENGTH ||
    label.length > CUSTOM_ADDRESS_MAX_LENGTH ||
    !LABEL.test(label)
  ) {
    return "format";
  }
  const joined = label.replaceAll("-", "");
  if (
    RESERVED_NAMES.has(label) ||
    INFRASTRUCTURE.test(label) ||
    label.split("-").some((part) => PROTECTED_WORDS.has(part)) ||
    PROTECTED_PARTS.test(joined) ||
    PROTECTED_PARTS.test(joined.replace(/[0135]/g, (digit) => LOOK_ALIKES[digit]!))
  ) {
    return "reserved";
  }
  return null;
}

const REFUSAL_MESSAGES: Record<ConnectAddressRefusal, string> = {
  format: `Use ${CUSTOM_ADDRESS_MIN_LENGTH} to ${CUSTOM_ADDRESS_MAX_LENGTH} letters, numbers and single hyphens.`,
  reserved: "That name is reserved.",
  taken: "Someone else has that name.",
  other_machine: "Another of your machines uses that name. Give it up there first.",
};

export const customAddressRefusalMessage = (reason: ConnectAddressRefusal) =>
  REFUSAL_MESSAGES[reason];
