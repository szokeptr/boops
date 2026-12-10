import { AuthOrchestrationOperateScope, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as Socket from "effect/socket/Socket";

import { authenticateMediaRequest } from "../auth/http.ts";
import { requestUrl } from "../requestUrl.ts";
import * as BotCalls from "./BotCalls.ts";

const BOT_CALL_AUDIO_ROUTE = "/api/bots/call-audio";

// The call could not start; the close reason carries the message to show.
const CLOSE_CODES = {
  "not-configured": 4001,
  "not-found": 4004,
  rejected: 4003,
  unavailable: 4503,
} as const;

const parseControl = (text: string): { readonly type?: unknown; readonly muted?: unknown } => {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * A bot call for clients without WebRTC, such as the watch. Binary frames carry 24 kHz mono
 * 16-bit PCM both ways; the client sends `{"type":"mute","muted":true}` or `{"type":"end"}` as
 * text. The server closes the socket when the call ends.
 */
// Request middleware owns tracing, including long-lived WebSocket sessions.
const handler = Effect.fnUntraced(function* (calls: BotCalls.BotCalls["Service"]) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const url = requestUrl(request);
  if (Option.isNone(url) || request.headers.upgrade?.toLowerCase() !== "websocket") {
    return HttpServerResponse.text("Not Found", { status: 404 });
  }
  yield* authenticateMediaRequest(AuthOrchestrationOperateScope);
  const projectId = url.value.searchParams.get("projectId") ?? "";
  const threadId = url.value.searchParams.get("threadId") ?? "";
  if (projectId === "" || threadId === "") {
    return HttpServerResponse.text("Bad Request", { status: 400 });
  }
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const socket = yield* request.upgrade;
      const writer = yield* socket.writer;
      const connected = yield* calls
        .connect(
          { projectId: ProjectId.make(projectId), threadId: ThreadId.make(threadId) },
          (pcm) => writer.write(pcm).pipe(Effect.ignore),
        )
        .pipe(Effect.result);
      if (connected._tag === "Failure") {
        const error = connected.failure;
        yield* writer.write(new Socket.CloseEvent(CLOSE_CODES[error.reason], error.message));
        return HttpServerResponse.empty();
      }
      const call = connected.success;
      yield* writer.write(`{"type":"connected"}`);
      const reader = yield* socket.reader;
      const listen = Effect.gen(function* () {
        while (true) {
          for (const frame of yield* reader.pull) {
            if (typeof frame !== "string") {
              yield* call.sendAudio(frame);
              continue;
            }
            const message = parseControl(frame);
            if (message.type === "mute") {
              yield* call.setMuted(message.muted === true);
            } else if (message.type === "end") {
              return;
            }
          }
        }
      }).pipe(Effect.catchTags({ SocketError: () => Effect.void }));
      yield* Effect.raceFirst(listen, call.ended).pipe(
        Effect.ensuring(calls.end({ callId: call.callId })),
      );
      yield* writer.write(new Socket.CloseEvent(1000, "call ended")).pipe(Effect.ignore);
      return HttpServerResponse.empty();
    }),
  );
});

export const routeLayer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const calls = yield* BotCalls.BotCalls;
    yield* router.add("GET", BOT_CALL_AUDIO_ROUTE, handler(calls));
  }),
);
