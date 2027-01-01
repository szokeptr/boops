import {
  type BotMcpListBotsResult,
  type BotMcpMessageBotResult,
  EnvironmentId,
  PeerBot,
  type PeerBotAnswer,
  PeerBotRequest,
  type Project,
  ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { BotFamilyError, isBot } from "../bots/botFamily.ts";
import * as Bots from "../bots/Bots.ts";
import * as BotTurnTrust from "../bots/BotTurnTrust.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as AccountPeers from "./AccountPeers.ts";

/** How long a list may hold up the bot that asks for it; a slower machine shows as offline. */
const LIST_TIMEOUT = "6 seconds";
/** How long sending may hold up the bot; the message is kept, and goes on by itself. */
const SEND_WAIT = "12 seconds";
const RETRY_TICK = "30 seconds";
/** Hearing from a machine sends what waits for it, but not more often than this. */
const WAKE_GAP_MILLIS = Duration.toMillis("10 seconds");
/** Undelivered this long, a message is given up and its bot is told. */
const KEEP_FOR = Duration.days(3);
/** Settled messages are kept this long, so a late retry is still recognised. */
const REMEMBER_FOR = Duration.days(30);
const EXCERPT_CHARS = 200;

/** Another machine could not hand over or check something now; asking again may work. */
export class PeerBotsBusyError extends Schema.TaggedError<PeerBotsBusyError>()(
  "PeerBotsBusyError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "This machine could not take the message right now.";
  }
}

/**
 * Bots on the account's other machines, next to the ones here. A bot is reached there under the
 * same rule as here, except that no family spans machines, and a confined turn (`BotTurnTrust`)
 * may only answer a bot there, once per message it got. The receiving machine decides; what runs
 * there runs with the receiving bot's own permissions.
 */
export class PeerBots extends Context.Service<
  PeerBots,
  {
    /** The bots the bot in `threadId` may message, on this machine and the others. */
    readonly reachableFrom: (input: {
      readonly projectId: ProjectId;
      readonly threadId: ThreadId;
    }) => Effect.Effect<BotMcpListBotsResult, BotFamilyError>;
    /**
     * Posts into another bot's conversation, here or on another machine. A machine that does not
     * take it now gets it later; the bot is told if that never works out.
     */
    readonly message: (input: {
      readonly fromProjectId: ProjectId;
      readonly fromThreadId: ThreadId;
      readonly toProjectId: ProjectId;
      readonly environmentId?: EnvironmentId | undefined;
      readonly text: string;
    }) => Effect.Effect<BotMcpMessageBotResult, BotFamilyError>;
    /** Answers another machine's signed request. */
    readonly answer: (
      proof: string,
    ) => Effect.Effect<
      PeerBotAnswer,
      AccountPeers.PeerProofRejectedError | AccountPeers.PeerProofUncheckedError | PeerBotsBusyError
    >;
    /** Keeps trying to deliver waiting messages, until interrupted. */
    readonly deliverWaiting: Effect.Effect<void>;
  }
>()("boops/peerBots/PeerBots") {}

interface MessageRow {
  readonly environment_id: string;
  readonly id: string;
  readonly bot_project_id: string;
  readonly peer_project_id: string;
  readonly peer_name: string;
  readonly request_json: string | null;
  readonly status: string;
  readonly note: string | null;
  readonly sender_waits: number;
  readonly created_at: string;
}

interface Machine {
  readonly peer: AccountPeers.AccountPeer;
  readonly name: string;
  readonly online: boolean;
  /** Why it gave no list, when it did not. */
  readonly problem: string | null;
  readonly bots: ReadonlyArray<PeerBot>;
}

const BotsJson = Schema.fromJsonString(Schema.Array(PeerBot));
const decodeBots = Schema.decodeUnknownEffect(BotsJson);
const encodeBots = Schema.encodeEffect(BotsJson);
const RequestJson = Schema.fromJsonString(PeerBotRequest);
const decodeRequest = Schema.decodeUnknownEffect(RequestJson);
const encodeRequest = Schema.encodeEffect(RequestJson);

/** What a message from another machine is called in the conversation it lands in. */
const receivedMessageId = (from: EnvironmentId, id: string) => `bot-peer:${from}:${id}`;

const isDelivery = Schema.is(Schema.Literals(["started", "queued", "steered", "restarted"]));

const ONLY_ANSWERS = {
  "home-folder":
    "You stay in your home folder, so across machines you can only answer a bot's message, once, while you work on it.",
  "outside-chat":
    "You also talk in an outside chat, so across machines you can only answer a bot's message, once, while you work on it.",
  message:
    "This turn came from a bot with limited reach, so across machines you can only answer the message you are working on, once.",
} satisfies Record<BotTurnTrust.Confinement, string>;

const unavailable = (detail: string) => new BotFamilyError({ reason: "unavailable", detail });
const unreadable = () => unavailable("Could not read the bots.");
const neitherTalks = (name: string) =>
  `Neither you nor ${name} talks with any bot, and bots on different machines have no family. The user can turn on "Talks with any bot" in either bot's settings.`;

const excerpt = (text: string) =>
  text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const bots = yield* Bots.Bots;
  const projects = yield* ProjectService.ProjectService;
  const trust = yield* BotTurnTrust.BotTurnTrust;
  const peers = yield* AccountPeers.AccountPeers;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const random = yield* SecureRandom.SecureRandom;
  const scope = yield* Effect.scope;
  const environmentId = yield* environment.getEnvironmentId;
  const sendLocks = yield* KeyedLock.make<EnvironmentId>();
  const receiveLocks = yield* KeyedLock.make<string>();
  const lastFlush = new Map<EnvironmentId, number>();

  const requireBot = Effect.fn("PeerBots.requireBot")(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId).pipe(Effect.mapError(unreadable));
    if (Option.isNone(project) || !isBot(project.value)) {
      return yield* new BotFamilyError({
        reason: "not-found",
        detail: "Only a bot can use this.",
      });
    }
    return project.value;
  });

  const currentTurn = (threadId: ThreadId) =>
    trust.currentTurn(threadId).pipe(Effect.mapError((error) => unavailable(error.message)));

  /** What a machine calls itself, or what the relay calls it until it has answered once. */
  const nameOf = (peer: AccountPeers.AccountPeer) =>
    sql<{ readonly label: string }>`
      SELECT label FROM peer_bot_machines WHERE environment_id = ${peer.environmentId}
    `.pipe(
      Effect.map((rows) => rows[0]?.label ?? peer.label),
      Effect.orElseSucceed(() => peer.label),
    );

  /** What `peer` lists now, or what it listed last when it does not answer. */
  const lookAt = Effect.fn("PeerBots.lookAt")(function* (peer: AccountPeers.AccountPeer) {
    const answer = yield* peers
      .call(peer, { type: "list" })
      .pipe(Effect.timeout(LIST_TIMEOUT), Effect.result);
    if (answer._tag === "Success" && answer.success.type === "bots") {
      const { label, bots: listed } = answer.success;
      yield* encodeBots(listed).pipe(
        Effect.flatMap(
          (json) => sql`
            INSERT INTO peer_bot_machines (environment_id, label, bots_json)
            VALUES (${peer.environmentId}, ${label}, ${json})
            ON CONFLICT (environment_id) DO UPDATE SET
              label = excluded.label, bots_json = excluded.bots_json
          `,
        ),
        Effect.ignoreCause({ log: true }),
      );
      return { peer, name: label, online: true, problem: null, bots: listed } satisfies Machine;
    }
    return {
      ...(yield* lastSeen(peer)),
      problem:
        answer._tag === "Failure" && answer.failure._tag === "PeerCallError"
          ? answer.failure.message
          : `${peer.label} did not answer in time.`,
    } satisfies Machine;
  });

  const lastSeen = Effect.fn("PeerBots.lastSeen")(function* (peer: AccountPeers.AccountPeer) {
    const rows = yield* sql<{ readonly label: string; readonly bots_json: string }>`
      SELECT label, bots_json FROM peer_bot_machines WHERE environment_id = ${peer.environmentId}
    `.pipe(Effect.orElseSucceed(() => []));
    const row = rows[0];
    return {
      peer,
      name: row?.label ?? peer.label,
      online: false,
      problem: null,
      bots:
        row === undefined
          ? []
          : yield* decodeBots(row.bots_json).pipe(Effect.orElseSucceed(() => [])),
    } satisfies Machine;
  });

  /** The message from that bot that the turn is working on, if this bot has not answered it yet. */
  const unanswered = Effect.fn("PeerBots.unanswered")(function* (
    turn: { readonly messageIds: ReadonlyArray<string> },
    from: EnvironmentId,
    peerProjectId: ProjectId,
  ) {
    const rows = yield* sql<{ readonly id: string }>`
      SELECT id FROM peer_bot_messages
      WHERE direction = 'in' AND environment_id = ${from} AND peer_project_id = ${peerProjectId}
        AND answered_by IS NULL
    `.pipe(Effect.mapError(unreadable));
    return rows.find((row) => turn.messageIds.includes(receivedMessageId(from, row.id)))?.id;
  });

  const reachableFrom: PeerBots["Service"]["reachableFrom"] = Effect.fn("PeerBots.reachableFrom")(
    function* (input) {
      const here = (yield* bots.reachableFrom(input.projectId)).map(({ bot, relation }) => ({
        projectId: bot.id,
        name: bot.title,
        relation,
        archived: bot.archivedAt != null,
      }));
      const project = yield* projects.getById(input.projectId).pipe(Effect.mapError(unreadable));
      const self = Option.getOrUndefined(project);
      if (!isBot(self)) return { bots: here };
      const others = yield* peers.others.pipe(
        Effect.catchTags({
          AccountPeersUnavailableError: (error) =>
            Effect.succeed(error.reason === "not-linked" ? [] : error.message),
        }),
      );
      if (typeof others === "string") return { bots: here, note: others };
      if (others.length === 0) return { bots: here };
      const turn = yield* currentTurn(input.threadId);
      const machines = yield* Effect.forEach(others, lookAt, { concurrency: "unbounded" });
      let hidden = 0;
      const there = yield* Effect.forEach(
        machines.flatMap((machine) => machine.bots.map((bot) => ({ machine, bot }))),
        Effect.fnUntraced(function* ({ machine, bot }) {
          const reachable =
            (self.talksWithAnyBot === true || bot.talksWithAnyBot) &&
            (turn.confinedBy === null ||
              (yield* unanswered(turn, machine.peer.environmentId, bot.projectId)) !== undefined);
          if (!reachable) {
            hidden += 1;
            return [];
          }
          return [
            {
              projectId: bot.projectId,
              name: bot.name,
              relation: "other" as const,
              archived: bot.archived,
              machine: {
                environmentId: machine.peer.environmentId,
                name: machine.name,
                online: machine.online,
              },
            },
          ];
        }),
      );
      const notes = machines.flatMap((machine) =>
        machine.problem !== null && machine.bots.length === 0
          ? [`${machine.problem} Its bots are not known yet.`]
          : [],
      );
      if (hidden > 0) {
        notes.push(
          turn.confinedBy !== null
            ? `Bots on the user's other machines are left out. ${ONLY_ANSWERS[turn.confinedBy]}`
            : `${hidden} more on the user's other machines are left out: neither you nor they talk with any bot. The user can turn on "Talks with any bot" in a bot's settings.`,
        );
      }
      return {
        bots: [...here, ...there.flat()],
        ...(notes.length === 0 ? {} : { note: notes.join(" ") }),
      };
    },
  );

  const findPeer = (target: EnvironmentId) =>
    peers.others.pipe(Effect.map((others) => others.find((peer) => peer.environmentId === target)));

  /** Settles a message that still waits. Says whether its bot must be told, or nothing if it had. */
  const settle = (row: MessageRow, status: "delivered" | "failed", note: string) =>
    sql<{ readonly sender_waits: number }>`
      UPDATE peer_bot_messages SET status = ${status}, note = ${note}
      WHERE direction = 'out' AND environment_id = ${row.environment_id} AND id = ${row.id}
        AND status = 'waiting'
      RETURNING sender_waits
    `.pipe(Effect.map((rows) => rows[0] && { tell: rows[0].sender_waits === 0 }));

  const giveUp = Effect.fn("PeerBots.giveUp")(function* (row: MessageRow, reason: string) {
    const settled = yield* settle(row, "failed", reason);
    if (settled === undefined) return;
    // A confined bot's answer did not arrive, so it may answer that message again.
    yield* sql`
      UPDATE peer_bot_messages SET answered_by = NULL
      WHERE direction = 'in' AND environment_id = ${row.environment_id} AND answered_by = ${row.id}
    `;
    if (!settled.tell) return;
    const request = yield* decodeRequest(row.request_json).pipe(Effect.option);
    const sent = Option.isSome(request) && request.value.type === "message" ? request.value : null;
    const machines = yield* sql<{ readonly label: string }>`
      SELECT label FROM peer_bot_machines WHERE environment_id = ${row.environment_id}
    `;
    yield* bots
      .postFromMachine({
        id: `bot-peer-undelivered:${row.id}`,
        toProjectId: ProjectId.make(row.bot_project_id),
        from: {
          projectId: ProjectId.make(row.peer_project_id),
          name: row.peer_name,
          machine: {
            environmentId: EnvironmentId.make(row.environment_id),
            name: machines[0]?.label ?? "another machine",
          },
        },
        text:
          sent === null ? reason : `${reason}\n\n> ${excerpt(sent.text).replaceAll("\n", "\n> ")}`,
        // It quotes a confined turn, so the turn it starts is held to the same limits.
        confined: sent === null || sent.from.confined,
        undelivered: true,
      })
      .pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Could not tell a bot that its message was not delivered", { cause }),
        ),
      );
  });

  const waitingFor = (target: EnvironmentId) => sql<MessageRow>`
    SELECT * FROM peer_bot_messages
    WHERE direction = 'out' AND environment_id = ${target} AND status = 'waiting'
    ORDER BY rowid
  `;

  /** Keeps `rows` for later with the reason so far, and gives up on those kept too long. */
  const keep = Effect.fn("PeerBots.keep")(function* (rows: ReadonlyArray<MessageRow>, why: string) {
    const keptSince = DateTime.formatIso(DateTime.subtractDuration(yield* DateTime.now, KEEP_FOR));
    for (const row of rows) {
      yield* row.created_at < keptSince
        ? giveUp(row, `Not delivered in 3 days. ${why}`)
        : sql`
            UPDATE peer_bot_messages SET note = ${why}
            WHERE direction = 'out' AND environment_id = ${row.environment_id} AND id = ${row.id}
              AND status = 'waiting'
          `;
    }
  });

  /** Sends what waits for a machine, oldest first, until that machine does not answer. */
  const flush = Effect.fn("PeerBots.flush")(
    function* (target: EnvironmentId) {
      lastFlush.set(target, yield* Clock.currentTimeMillis);
      const rows = yield* waitingFor(target);
      if (rows.length === 0) return;
      const found = yield* findPeer(target).pipe(Effect.result);
      if (found._tag === "Failure") return yield* keep(rows, found.failure.message);
      if (found.success === undefined) {
        for (const row of rows) {
          yield* giveUp(
            row,
            "Not delivered: that machine cannot be reached through this Boops Connect account anymore.",
          );
        }
        return;
      }
      const peer = { ...found.success, label: yield* nameOf(found.success) };
      for (const [index, row] of rows.entries()) {
        const request = yield* decodeRequest(row.request_json).pipe(Effect.option);
        if (Option.isNone(request)) {
          yield* giveUp(row, "Not delivered: this version of Boops cannot send it anymore.");
          continue;
        }
        const sent = yield* peers.call(peer, request.value).pipe(Effect.result);
        if (sent._tag === "Success") {
          if (sent.success.type === "accepted") {
            yield* settle(row, "delivered", sent.success.delivery);
          } else if (sent.success.type === "refused") {
            yield* giveUp(row, `Not delivered: ${sent.success.reason}`);
          }
        } else if (sent.failure.reason === "rejected") {
          yield* giveUp(row, `Not delivered: ${sent.failure.message}`);
        } else if (sent.failure.reason === "busy") {
          // Only this one could not be taken; the others need not wait behind it.
          yield* keep([row], sent.failure.message);
        } else {
          return yield* keep(rows.slice(index), sent.failure.message);
        }
      }
    },
    (effect, target) =>
      sendLocks
        .withLock(target, effect)
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not deliver messages to another machine", { cause }),
          ),
        ),
  );

  /** The machine and bot a message names: from the last lists first, then by asking around. */
  const findBot = Effect.fn("PeerBots.findBot")(function* (input: {
    readonly fromProjectId: ProjectId;
    readonly toProjectId: ProjectId;
    readonly environmentId?: EnvironmentId | undefined;
  }) {
    const others = (yield* peers.others.pipe(
      Effect.catchTags({
        AccountPeersUnavailableError: (error) =>
          // Nothing named another machine, so this is just a bot that does not exist here.
          error.reason === "not-linked" && input.environmentId === undefined
            ? Effect.succeed([])
            : Effect.fail(unavailable(error.message)),
      }),
    )).filter(
      (peer) => input.environmentId === undefined || peer.environmentId === input.environmentId,
    );
    const pick = (machines: ReadonlyArray<Machine>) =>
      machines.flatMap((machine) => {
        const bot = machine.bots.find((candidate) => candidate.projectId === input.toProjectId);
        return bot === undefined ? [] : [{ machine, bot }];
      })[0];
    const self = yield* requireBot(input.fromProjectId);
    const mayTalk = (bot: PeerBot) => self.talksWithAnyBot === true || bot.talksWithAnyBot;
    const known = pick(yield* Effect.forEach(others, lastSeen));
    if (known !== undefined && mayTalk(known.bot)) return known;
    const found =
      pick(yield* Effect.forEach(others, lookAt, { concurrency: "unbounded" })) ?? known;
    if (found === undefined) {
      return yield* new BotFamilyError({
        reason: "unrelated",
        detail: "That is not a bot you can reach. list_bots lists the ones you can.",
      });
    }
    if (!mayTalk(found.bot)) {
      return yield* new BotFamilyError({
        reason: "unrelated",
        detail: neitherTalks(found.bot.name),
      });
    }
    return found;
  });

  const sendAway = Effect.fn("PeerBots.sendAway")(function* (
    input: Parameters<PeerBots["Service"]["message"]>[0],
  ) {
    const from = yield* requireBot(input.fromProjectId);
    const { machine, bot } = yield* findBot(input);
    const target = machine.peer.environmentId;
    const to = { name: bot.name, environmentId: target, machine: machine.name };
    const turn = yield* currentTurn(input.fromThreadId);
    const confined = turn.confinedBy !== null;
    const answering =
      turn.confinedBy === null ? undefined : yield* unanswered(turn, target, bot.projectId);
    if (turn.confinedBy !== null && answering === undefined) {
      return yield* new BotFamilyError({
        reason: "unrelated",
        detail: `${ONLY_ANSWERS[turn.confinedBy]} You are not working on one from ${bot.name}. Tell the user if they should pass it on.`,
      });
    }
    const id = yield* random
      .uuidV4()
      .pipe(Effect.mapError(() => unavailable("Could not send the message.")));
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    yield* encodeRequest({
      type: "message",
      id,
      from: {
        projectId: from.id,
        name: from.title.slice(0, 200),
        talksWithAnyBot: from.talksWithAnyBot === true,
        confined,
      },
      toProjectId: bot.projectId,
      text: input.text,
      ...(answering === undefined ? {} : { answers: answering }),
    }).pipe(
      Effect.flatMap((json) =>
        sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`
              INSERT INTO peer_bot_messages (
                direction, environment_id, id, bot_project_id, peer_project_id, peer_name,
                request_json, status, created_at
              ) VALUES (
                'out', ${target}, ${id}, ${from.id}, ${bot.projectId}, ${bot.name},
                ${json}, 'waiting', ${createdAt}
              )
            `;
            if (answering !== undefined) {
              yield* sql`
                UPDATE peer_bot_messages SET answered_by = ${id}
                WHERE direction = 'in' AND environment_id = ${target} AND id = ${answering}
              `;
            }
          }),
        ),
      ),
      Effect.mapError(() => unavailable("Could not save the message.")),
    );
    // In its own fiber: the message goes on even when the bot stops waiting for it.
    const sending = yield* Effect.forkIn(flush(target), scope);
    // From here on the bot hears about a failure in its conversation, not from this call.
    const stopWaiting = sql<{ readonly note: string | null }>`
      UPDATE peer_bot_messages SET sender_waits = 0
      WHERE direction = 'out' AND environment_id = ${target} AND id = ${id} AND status = 'waiting'
      RETURNING note
    `;
    yield* Fiber.await(sending).pipe(
      Effect.timeoutOption(SEND_WAIT),
      Effect.onInterrupt(() => Effect.ignoreCause(stopWaiting, { log: true })),
    );
    const [waiting] = yield* stopWaiting.pipe(Effect.mapError(unreadable));
    if (waiting !== undefined) {
      return {
        delivery: "waiting",
        to,
        note: `${waiting.note ?? `${machine.name} has not answered yet.`} The message is saved and goes to ${bot.name} by itself once it can. Don't send it again. If that fails for 3 days, you will be told.`,
      } satisfies BotMcpMessageBotResult;
    }
    const [settled] = yield* sql<MessageRow>`
      SELECT * FROM peer_bot_messages
      WHERE direction = 'out' AND environment_id = ${target} AND id = ${id}
    `.pipe(Effect.mapError(unreadable));
    if (settled?.status === "delivered" && isDelivery(settled.note)) {
      return { delivery: settled.note, to } satisfies BotMcpMessageBotResult;
    }
    return yield* unavailable(settled?.note ?? "Could not send the message.");
  });

  const message: PeerBots["Service"]["message"] = Effect.fn("PeerBots.message")(function* (input) {
    const here =
      input.environmentId === undefined
        ? Option.isSome(
            yield* projects.getById(input.toProjectId).pipe(Effect.mapError(unreadable)),
          )
        : input.environmentId === environmentId;
    return here ? yield* bots.messageBot(input) : yield* sendAway(input);
  });

  const receive = Effect.fn("PeerBots.receive")(function* (
    peer: AccountPeers.AccountPeer,
    request: Extract<PeerBotRequest, { readonly type: "message" }>,
  ) {
    const refused = (reason: string) => ({ type: "refused", reason }) satisfies PeerBotAnswer;
    const [known] = yield* sql<{ readonly note: string | null }>`
      SELECT note FROM peer_bot_messages
      WHERE direction = 'in' AND environment_id = ${peer.environmentId} AND id = ${request.id}
    `;
    if (known !== undefined) {
      return {
        type: "accepted",
        delivery: isDelivery(known.note) ? known.note : "queued",
      } satisfies PeerBotAnswer;
    }
    const { from } = request;
    const to: Project | undefined = Option.getOrUndefined(
      yield* projects.getById(request.toProjectId),
    );
    if (!isBot(to)) return refused("There is no such bot on that machine anymore.");
    if (to.talksWithAnyBot !== true && !from.talksWithAnyBot)
      return refused(neitherTalks(to.title));
    if (from.confined) {
      // Only an answer to something `to` itself sent, and only the first one.
      const answered =
        request.answers === undefined
          ? []
          : yield* sql`
              UPDATE peer_bot_messages SET answered_by = ${request.id}
              WHERE direction = 'out' AND environment_id = ${peer.environmentId}
                AND id = ${request.answers} AND bot_project_id = ${to.id}
                AND peer_project_id = ${from.projectId} AND status <> 'failed'
                AND (answered_by IS NULL OR answered_by = ${request.id})
              RETURNING id
            `;
      if (answered.length === 0) {
        return refused(
          `From there you can only answer ${to.title}, once for each message it sends.`,
        );
      }
    }
    const posted = yield* bots
      .postFromMachine({
        id: receivedMessageId(peer.environmentId, request.id),
        toProjectId: to.id,
        from: {
          projectId: from.projectId,
          name: from.name,
          machine: { environmentId: peer.environmentId, name: yield* nameOf(peer) },
        },
        text: request.text,
        confined: from.confined,
      })
      .pipe(Effect.result);
    if (posted._tag === "Failure") {
      // Final, so the sender hears why now and later messages do not wait behind this one.
      yield* sql`
        UPDATE peer_bot_messages SET answered_by = NULL
        WHERE direction = 'out' AND environment_id = ${peer.environmentId}
          AND answered_by = ${request.id}
      `;
      return refused(posted.failure.message);
    }
    const { delivery } = posted.success;
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO peer_bot_messages (
        direction, environment_id, id, bot_project_id, peer_project_id, peer_name, status, note,
        created_at
      ) VALUES (
        'in', ${peer.environmentId}, ${request.id}, ${to.id}, ${from.projectId}, ${from.name},
        'delivered', ${delivery}, ${createdAt}
      )
    `;
    return { type: "accepted", delivery } satisfies PeerBotAnswer;
  });

  const answer: PeerBots["Service"]["answer"] = Effect.fn("PeerBots.answer")(function* (proof) {
    const { peer, request } = yield* peers.verify(proof);
    // It is up, so what waits for it can go now.
    const now = yield* Clock.currentTimeMillis;
    if (now - (lastFlush.get(peer.environmentId) ?? 0) >= WAKE_GAP_MILLIS) {
      yield* Effect.forkIn(flush(peer.environmentId), scope);
    }
    const busy = (cause: unknown) => new PeerBotsBusyError({ cause });
    if (request.type === "message") {
      return yield* receiveLocks
        .withLock(`${peer.environmentId}:${request.id}`, receive(peer, request))
        .pipe(Effect.mapError(busy));
    }
    const shells = yield* projects.listShells().pipe(Effect.mapError(busy));
    const { label } = yield* environment.getDescriptor;
    return {
      type: "bots",
      label,
      bots: shells.filter(isBot).map((shell) => ({
        projectId: shell.id,
        name: shell.title.slice(0, 200),
        talksWithAnyBot: shell.talksWithAnyBot === true,
        archived: shell.archivedAt != null,
      })),
    };
  });

  const deliverWaiting = Effect.gen(function* () {
    const now = yield* DateTime.now;
    const rememberSince = DateTime.formatIso(DateTime.subtractDuration(now, REMEMBER_FOR));
    yield* sql`
      DELETE FROM peer_bot_messages
      WHERE status <> 'waiting' AND created_at < ${rememberSince}
    `;
    // A send that a restart cut off has nobody left waiting for its result.
    yield* sql`UPDATE peer_bot_messages SET sender_waits = 0 WHERE status = 'waiting'`;
    return yield* Effect.forever(
      Effect.gen(function* () {
        const waiting = yield* sql<{ readonly environment_id: string }>`
          SELECT DISTINCT environment_id FROM peer_bot_messages WHERE status = 'waiting'
        `;
        yield* Effect.forEach(
          waiting.map((row) => EnvironmentId.make(row.environment_id)),
          flush,
          { concurrency: "unbounded", discard: true },
        );
      }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Could not look for messages waiting for other machines", { cause }),
        ),
        Effect.andThen(Effect.sleep(RETRY_TICK)),
      ),
    );
  }).pipe(Effect.ignoreCause({ log: true }));

  return PeerBots.of({ reachableFrom, message, answer, deliverWaiting });
});

export const layer = Layer.effect(PeerBots, make);
