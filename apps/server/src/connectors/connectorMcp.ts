/** Just enough of an MCP Streamable HTTP client to probe a server, count its tools and call one. */
import { ConnectorError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HttpBody from "effect/http/HttpBody";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

import { send } from "./connectorOAuth.ts";

const PROTOCOL_VERSION = "2025-06-18";
// A server that pages forever must not hold a check open.
const MAX_TOOL_PAGES = 20;

const initialize = {
  jsonrpc: "2.0",
  id: 0,
  method: "initialize",
  params: {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "pocks", version: "1" },
  },
};

const request = (
  method: "POST" | "DELETE",
  url: string,
  headers: Readonly<Record<string, string>>,
  body?: unknown,
) =>
  HttpClientRequest.make(method)(url).pipe(
    HttpClientRequest.setHeaders({
      accept: "application/json, text/event-stream",
      ...headers,
    }),
    body === undefined
      ? (request) => request
      : HttpClientRequest.setBody(HttpBody.text(JSON.stringify(body), "application/json")),
  );

const JsonRpcResponse = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.Number, Schema.String, Schema.Null])),
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
});
const decodeResponse = Schema.decodeUnknownOption(Schema.fromJsonString(JsonRpcResponse));
const ToolsPage = Schema.Struct({
  tools: Schema.Array(Schema.Unknown),
  nextCursor: Schema.optionalKey(Schema.String),
});
const decodeToolsPage = Schema.decodeUnknownOption(ToolsPage);

/** The JSON-RPC response with `id`, from a JSON body or any event of an SSE body. */
const responseFor = (contentType: string | undefined, text: string, id: number) => {
  const candidates = contentType?.includes("text/event-stream")
    ? text
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim())
    : [text];
  for (const candidate of candidates) {
    const decoded = decodeResponse(candidate);
    if (decoded._tag === "Some" && decoded.value.id === id) return decoded.value;
  }
  return undefined;
};

/** How the server answers an `initialize` with `headers`: its status and any bearer challenge. */
export const probe = Effect.fn("ConnectorMcp.probe")(function* (
  url: string,
  headers: Readonly<Record<string, string>>,
) {
  const { response } = yield* send(request("POST", url, headers, initialize));
  return { status: response.status, challenge: response.headers["www-authenticate"] };
});

type Ask = (
  method: string,
  params: Readonly<Record<string, unknown>>,
) => Effect.Effect<unknown, ConnectorError, HttpClient.HttpClient>;

/**
 * Initializes a session, runs `use` in it, and ends it. A 401 or 403 fails with `not_connected`;
 * any other refusal with `test_failed`.
 */
const withSession = Effect.fn("ConnectorMcp.withSession")(function* <A>(
  url: string,
  headers: Readonly<Record<string, string>>,
  use: (ask: Ask) => Effect.Effect<A, ConnectorError, HttpClient.HttpClient>,
) {
  const refused = (status: number) =>
    new ConnectorError({
      reason: status === 401 || status === 403 ? "not_connected" : "test_failed",
      detail: `HTTP ${status}`,
    });
  const init = yield* send(request("POST", url, headers, initialize));
  if (init.response.status !== 200) return yield* refused(init.response.status);
  const initialized = responseFor(init.response.headers["content-type"], init.text, 0);
  if (initialized === undefined || initialized.error !== undefined) {
    return yield* new ConnectorError({ reason: "test_failed", detail: "initialize" });
  }
  const sessionId = init.response.headers["mcp-session-id"];
  const sessionHeaders = {
    ...headers,
    "mcp-protocol-version": PROTOCOL_VERSION,
    ...(sessionId === undefined ? {} : { "mcp-session-id": sessionId }),
  };
  let nextId = 1;
  const ask: Ask = Effect.fnUntraced(function* (method, params) {
    const id = nextId++;
    const answered = yield* send(
      request("POST", url, sessionHeaders, { jsonrpc: "2.0", id, method, params }),
    );
    if (answered.response.status !== 200) return yield* refused(answered.response.status);
    const result = responseFor(answered.response.headers["content-type"], answered.text, id);
    if (result === undefined || result.error !== undefined) {
      return yield* new ConnectorError({ reason: "test_failed", detail: method });
    }
    return result.result;
  });
  return yield* Effect.gen(function* () {
    const notified = yield* send(
      request("POST", url, sessionHeaders, { jsonrpc: "2.0", method: "notifications/initialized" }),
    );
    if (notified.response.status >= 400) return yield* refused(notified.response.status);
    return yield* use(ask);
  }).pipe(
    Effect.ensuring(
      sessionId === undefined
        ? Effect.void
        : send(request("DELETE", url, sessionHeaders)).pipe(Effect.ignore),
    ),
  );
});

/** Lists every tool in a session of its own. */
export const countTools = Effect.fn("ConnectorMcp.countTools")(function* (
  url: string,
  headers: Readonly<Record<string, string>>,
) {
  return yield* withSession(
    url,
    headers,
    Effect.fnUntraced(function* (ask) {
      let count = 0;
      let cursor: string | undefined;
      for (let page = 1; page <= MAX_TOOL_PAGES; page++) {
        const tools = decodeToolsPage(
          yield* ask("tools/list", cursor === undefined ? {} : { cursor }),
        );
        if (tools._tag === "None") {
          return yield* new ConnectorError({ reason: "test_failed", detail: "tools/list" });
        }
        count += tools.value.tools.length;
        cursor = tools.value.nextCursor;
        if (cursor === undefined) break;
      }
      return count;
    }),
  );
});

export interface ConnectorToolCall {
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

const ToolResult = Schema.Struct({
  isError: Schema.optionalKey(Schema.Boolean),
  structuredContent: Schema.optionalKey(Schema.Unknown),
  // Timelines keep the text alone, where MCP sends a list of parts.
  content: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
    ]),
  ),
});
const decodeToolResult = Schema.decodeUnknownOption(ToolResult);
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** The structured answer of an MCP tool result, or its text read as JSON; else null. */
export function toolResultValue(result: unknown): unknown {
  const decoded = decodeToolResult(result);
  if (decoded._tag === "None" || decoded.value.isError === true) return null;
  if (decoded.value.structuredContent !== undefined) return decoded.value.structuredContent;
  const { content } = decoded.value;
  const text = decodeJson(typeof content === "string" ? content : content?.[0]?.text);
  return text._tag === "Some" ? text.value : null;
}

/** Runs tool calls one after another in one session, for a caller without a model. */
export const callTools = Effect.fn("ConnectorMcp.callTools")(function* <A>(
  url: string,
  headers: Readonly<Record<string, string>>,
  use: (
    call: (
      tool: ConnectorToolCall,
    ) => Effect.Effect<unknown, ConnectorError, HttpClient.HttpClient>,
  ) => Effect.Effect<A, ConnectorError, HttpClient.HttpClient>,
) {
  return yield* withSession(url, headers, (ask) =>
    use((tool) => ask("tools/call", { ...tool }).pipe(Effect.map(toolResultValue))),
  );
});
