import {
  type BotArchiveInput,
  type BotArchiveResult,
  type BotChildStart,
  type BotCreateInput,
  type BotCreateResult,
  type BotDeleteInput,
  type BotFamilyAuthor,
  type BotMcpDelivery,
  type BotMcpReactResult,
  type BotMessageOrigin,
  type BotRelation,
  type BotUnarchiveInput,
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  MessageId,
  type ModelSelection,
  type OrchestrationProjectShell,
  type Project,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { familySpec, lookFor } from "@t3tools/shared/botAvatar";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { newProjectFolderName } from "@t3tools/shared/path";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { BotFamilyError, reachableBots } from "./botFamily.ts";
import * as BotTurnTrust from "./BotTurnTrust.ts";
import { latestReactableMessage } from "./reactionTarget.ts";

export class BotHomeFolderError extends Schema.TaggedError<BotHomeFolderError>()(
  "BotHomeFolderError",
  {
    folder: Schema.String,
    action: Schema.optional(Schema.Literals(["create", "remove"])),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return this.action === "remove"
      ? "Deleted the bot, but failed to remove its home folder."
      : "Failed to create the bot's home folder.";
  }
}

export class BotFolderNotRemovableError extends Schema.TaggedError<BotFolderNotRemovableError>()(
  "BotFolderNotRemovableError",
  { folder: Schema.String },
) {
  override get message(): string {
    return "Only a home folder inside ~/boops is removed with its bot. Delete it without removing the folder.";
  }
}

export class BotCreateError extends Schema.TaggedError<BotCreateError>()("BotCreateError", {
  stage: Schema.Literals(["project", "main-thread"]),
  workspaceRoot: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return this.stage === "project"
      ? "Failed to create the bot."
      : "Created the bot, but failed to start its conversation.";
  }
}

export interface BotCreateChildInput {
  readonly parentProjectId: ProjectId;
  /** The thread the parent creates it from. */
  readonly fromThreadId: ThreadId;
  readonly name: string;
  /** Defaults to the parent's model. */
  readonly modelSelection?: ModelSelection;
  readonly mode: BotChildStart;
  readonly brief?: string;
}

/** What the user approves when a bot without the bypass creates another. */
export interface BotChildApproval {
  readonly parentName: string;
  readonly childName: string;
  readonly mode: BotChildStart;
  readonly brief?: string;
}

export interface BotFamilyMessage {
  readonly author: BotFamilyAuthor;
  readonly text: string;
  readonly createdAt: string;
}

export class BotNotFoundError extends Schema.TaggedError<BotNotFoundError>()("BotNotFoundError", {
  projectId: ProjectId,
}) {
  override get message(): string {
    return "The bot was not found.";
  }
}

export class BotLifecycleError extends Schema.TaggedError<BotLifecycleError>()(
  "BotLifecycleError",
  {
    operation: Schema.Literals(["archive", "unarchive", "delete"]),
    projectId: ProjectId,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} the bot.`;
  }
}

export class Bots extends Context.Service<
  Bots,
  {
    /**
     * Creates `~/boops/<slug>/` with `memory/`, a project rooted there, its main thread, and a
     * heartbeat routine. Without a picked avatar, its look steps away from the environment's other bots.
     */
    readonly create: (
      input: BotCreateInput,
    ) => Effect.Effect<BotCreateResult, BotHomeFolderError | BotCreateError>;
    /**
     * A bot creates a child bot. Unless the parent may create bots without asking, `askUser`
     * must approve first. A brief replaces the hatching interview as the child's first turn.
     */
    readonly createChild: <E>(
      input: BotCreateChildInput,
      askUser: (approval: BotChildApproval) => Effect.Effect<boolean, E>,
    ) => Effect.Effect<BotCreateResult, E | BotFamilyError | BotHomeFolderError | BotCreateError>;
    /** Bots whose parent is `projectId`, archived ones included. */
    readonly childrenOf: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<OrchestrationProjectShell>, BotFamilyError>;
    /** The latest messages of a child's conversation, oldest first. */
    readonly readChild: (input: {
      readonly parentProjectId: ProjectId;
      readonly childProjectId: ProjectId;
      readonly limit: number;
    }) => Effect.Effect<ReadonlyArray<BotFamilyMessage>, BotFamilyError>;
    readonly messageChild: (input: {
      readonly parentProjectId: ProjectId;
      readonly fromThreadId: ThreadId;
      readonly childProjectId: ProjectId;
      readonly text: string;
    }) => Effect.Effect<BotMcpDelivery, BotFamilyError>;
    /** The bots `projectId` may message, each with what it is to `projectId`. */
    readonly reachableFrom: (
      projectId: ProjectId,
    ) => Effect.Effect<
      ReadonlyArray<{ readonly bot: OrchestrationProjectShell; readonly relation: BotRelation }>,
      BotFamilyError
    >;
    /** Posts into another bot's conversation, labelled with the sender and how to answer. */
    readonly messageBot: (input: {
      readonly fromProjectId: ProjectId;
      readonly fromThreadId: ThreadId;
      readonly toProjectId: ProjectId;
      readonly text: string;
    }) => Effect.Effect<BotMcpDelivery, BotFamilyError>;
    /**
     * Posts a message about a bot on another machine: one that bot sent, or why this bot's own
     * message to it was not delivered. Posting the same `id` again changes nothing.
     */
    readonly postFromMachine: (input: {
      readonly id: string;
      readonly toProjectId: ProjectId;
      readonly from: {
        readonly projectId: ProjectId;
        readonly name: string;
        readonly machine: NonNullable<BotMessageOrigin["machine"]>;
      };
      readonly text: string;
      readonly confined?: boolean;
      readonly undelivered?: boolean;
    }) => Effect.Effect<BotMcpDelivery, BotFamilyError>;
    /** Posts into the parent's conversation, labelled as from the child. */
    readonly reportToParent: (input: {
      readonly childProjectId: ProjectId;
      readonly fromThreadId: ThreadId;
      readonly text: string;
    }) => Effect.Effect<BotMcpDelivery, BotFamilyError>;
    /**
     * Posts into the bot's main conversation from one of its own background threads, such as
     * its heartbeat, labelled with that thread's title. A turn there tells the user.
     */
    readonly tellMainConversation: (input: {
      readonly projectId: ProjectId;
      readonly fromThreadId: ThreadId;
      readonly text: string;
    }) => Effect.Effect<BotMcpDelivery, BotFamilyError>;
    /**
     * Marks the current turn in the bot's main conversation as for the user. A turn another bot
     * started is otherwise background; the shell reads the call from the turn's items.
     */
    readonly tellUser: (input: {
      readonly projectId: ProjectId;
      readonly threadId: ThreadId;
    }) => Effect.Effect<{ readonly toldUser: true }, BotFamilyError>;
    /**
     * Sets the bot's reaction to the latest message the user or another bot sent into
     * `threadId`, one of its own threads; no emoji takes it back.
     */
    readonly reactToLatestMessage: (input: {
      readonly projectId: ProjectId;
      readonly threadId: ThreadId;
      readonly emoji: string | null;
    }) => Effect.Effect<BotMcpReactResult, BotFamilyError>;
    /** Moves every bot's routines that still post into its conversations, once at startup. */
    readonly moveRoutinesOffConversations: () => Effect.Effect<void>;
    /**
     * Pauses the bot's routines and heartbeat and hides it from the bot list; its threads and
     * home folder stay. `includeChildren` also archives the live bots below it. Returns every bot
     * it archived.
     */
    readonly archive: (
      input: BotArchiveInput,
    ) => Effect.Effect<BotArchiveResult, BotNotFoundError | BotLifecycleError>;
    /** Brings the bot back and turns on only the routines archiving paused. */
    readonly unarchive: (
      input: BotUnarchiveInput,
    ) => Effect.Effect<void, BotNotFoundError | BotLifecycleError>;
    /**
     * Removes the bot's routines, threads and project. The home folder goes only when asked, and
     * only when it lies inside `~/boops/`, or `~/pocks/` for bots made before the rename.
     */
    readonly delete: (
      input: BotDeleteInput,
    ) => Effect.Effect<
      void,
      BotNotFoundError | BotFolderNotRemovableError | BotHomeFolderError | BotLifecycleError
    >;
  }
>()("boops/bots/Bots") {}

const MAX_SLUG_ATTEMPTS = 100;

// New bots go in the first; bots made before the rename from Pocks keep their `~/pocks` home.
const BOT_HOME_BASES = ["boops", "pocks"] as const;

// The injected bot instructions drive the interview; this only gives the bot its first turn.
export const hatchKickoffText = (name: string) =>
  `You were just created and named ${name}. Start hatching.`;

export const childHatchKickoffText = (parentName: string, name: string) =>
  `You were just created by ${parentName}, another bot, and named ${name}. Start hatching.`;

export const childBriefKickoffText = (parentName: string, name: string, brief: string) =>
  `You were just created by ${parentName}, another bot, and named ${name}, from this brief instead of a hatching interview. Write PERSONA.md and your first memory notes from it, add a routine if it calls for one, then start. Tell ${parentName} what matters with report_to_parent.\n\nBrief:\n${brief}`;

// Agents read who sent a family message from this line; people see the sender on the message row.
const READ_TEXT_MAX_CHARS = 4_000;

interface Kickoff {
  readonly text: string;
  /** The parent's thread, when another bot starts this one. */
  readonly senderThreadId?: ThreadId;
}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const routines = yield* ScheduledTaskService.ScheduledTaskService;
  const random = yield* SecureRandom.SecureRandom;
  const settings = yield* ServerSettings.ServerSettingsService;
  const trust = yield* BotTurnTrust.BotTurnTrust;

  // Non-recursive mkdir atomically claims a slug; a taken one moves on to `<slug>-2`.
  const claimHome = Effect.fn("Bots.claimHome")(function* (name: string) {
    const root = path.join(yield* HostProcess.HomeDirectory, BOT_HOME_BASES[0]);
    yield* fileSystem
      .makeDirectory(root, { recursive: true })
      .pipe(Effect.mapError((cause) => new BotHomeFolderError({ folder: root, cause })));
    const slug = newProjectFolderName(name);
    for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt++) {
      const folder = path.join(root, attempt === 1 ? slug : `${slug}-${attempt}`);
      const claimed = yield* fileSystem.makeDirectory(folder).pipe(
        Effect.as(true),
        Effect.catchIf(
          (error) => error.reason._tag === "AlreadyExists",
          () => Effect.succeed(false),
        ),
        Effect.mapError((cause) => new BotHomeFolderError({ folder, cause })),
      );
      if (claimed) return folder;
    }
    return yield* new BotHomeFolderError({
      folder: path.join(root, slug),
      cause: `Every folder name for "${slug}" is taken.`,
    });
  });

  // A bot that missed its kickoff still hatches on the user's first message, so this never fails create.
  const kickOff = (id: string, threadId: ThreadId, kickoff: Kickoff) =>
    threads
      .dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`bot-hatch:${id}`),
        messageId: MessageId.make(`bot-hatch:${id}`),
        threadId,
        text: kickoff.text,
        attachments: [],
        createdBy: kickoff.senderThreadId === undefined ? "system" : "agent",
        creationSource: "server",
        ...(kickoff.senderThreadId === undefined ? {} : { senderThreadId: kickoff.senderThreadId }),
        dispatchMode: { type: "start_immediately" },
      })
      .pipe(
        Effect.asVoid,
        Effect.catch((cause) =>
          Effect.logWarning("bot hatching kickoff failed", { threadId, cause }),
        ),
      );

  const createBot = Effect.fn("Bots.create")(function* (
    input: Omit<BotCreateInput, "hatch">,
    family: { readonly parentBotProjectId?: ProjectId; readonly kickoff: Kickoff | null },
  ) {
    const workspaceRoot = yield* claimHome(input.name);
    const removeHome = fileSystem.remove(workspaceRoot, { recursive: true }).pipe(Effect.ignore);
    const id = yield* Effect.all([
      fileSystem
        .makeDirectory(path.join(workspaceRoot, "memory"))
        .pipe(Effect.mapError((cause) => new BotHomeFolderError({ folder: workspaceRoot, cause }))),
      random
        .uuidV4()
        .pipe(
          Effect.mapError(
            (cause) => new BotCreateError({ stage: "project", workspaceRoot, cause }),
          ),
        ),
    ]).pipe(
      Effect.map(([, uuid]) => uuid),
      Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : removeHome)),
    );
    const project = yield* projects
      .create({
        commandId: CommandId.make(`bot-project:${id}`),
        projectId: ProjectId.make(id),
        title: input.name,
        workspaceRoot,
        defaultModelSelection: input.modelSelection,
      })
      .pipe(
        // An interrupted or conflicting create can still leave an owner; only an unowned home goes.
        Effect.tapError(() =>
          projects.getByWorkspaceRoot(workspaceRoot).pipe(
            Effect.flatMap((owner) => (Option.isNone(owner) ? removeHome : Effect.void)),
            Effect.ignore,
          ),
        ),
        Effect.mapError((cause) => new BotCreateError({ stage: "project", workspaceRoot, cause })),
      );
    const mainThreadId = ThreadId.make(id);
    yield* threads
      .dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "server",
        commandId: CommandId.make(`bot-main-thread:${id}`),
        threadId: mainThreadId,
        projectId: project.id,
        title: input.name,
        modelSelection: input.modelSelection,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
      })
      .pipe(
        Effect.andThen(
          input.avatar === undefined
            ? projects.listShells().pipe(
                Effect.map((shells) =>
                  familySpec(
                    input.name,
                    shells
                      .filter((shell) => shell.id !== project.id)
                      .map((shell) => lookFor(shell.avatar, shell.title)),
                  ),
                ),
              )
            : Effect.succeed(input.avatar),
        ),
        Effect.flatMap((avatar) =>
          projects.update({
            commandId: CommandId.make(`bot-main-thread-record:${id}`),
            projectId: project.id,
            mainThreadId,
            avatar,
            ...(family.parentBotProjectId === undefined
              ? {}
              : { parentBotProjectId: family.parentBotProjectId }),
          }),
        ),
        Effect.mapError(
          (cause) => new BotCreateError({ stage: "main-thread", workspaceRoot, cause }),
        ),
      );
    // The bot works without it, and the user can add one, so a failure does not undo the bot.
    yield* routines
      .ensureDefaultHeartbeat({ projectId: project.id, mainThreadId })
      .pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Could not add the bot's heartbeat", { projectId: project.id, cause }),
        ),
      );
    if (family.kickoff !== null) yield* kickOff(id, mainThreadId, family.kickoff);
    return { projectId: project.id, mainThreadId } satisfies BotCreateResult;
  });

  const create: Bots["Service"]["create"] = ({ hatch, ...input }) =>
    createBot(input, { kickoff: (hatch ?? true) ? { text: hatchKickoffText(input.name) } : null });

  const familyError = (reason: BotFamilyError["reason"], detail: string) =>
    new BotFamilyError({ reason, detail });

  const requireBot = Effect.fn("Bots.requireBot")(function* (projectId: ProjectId) {
    const project = yield* projects
      .getById(projectId)
      .pipe(Effect.mapError(() => familyError("unavailable", "Could not read the bot.")));
    if (Option.isNone(project)) {
      return yield* familyError("not-found", `No bot has projectId ${projectId}.`);
    }
    return project.value;
  });

  const conversationOf = (bot: Project) =>
    bot.mainThreadId == null
      ? Effect.fail(familyError("not-found", `${bot.title} has no conversation yet.`))
      : Effect.succeed(bot.mainThreadId);

  const requireChild = Effect.fn("Bots.requireChild")(function* (
    parentProjectId: ProjectId,
    childProjectId: ProjectId,
  ) {
    const child = yield* requireBot(childProjectId);
    if (child.parentBotProjectId !== parentProjectId) {
      return yield* familyError("unrelated", `${child.title} is not a bot you created.`);
    }
    return child;
  });

  const send = (input: {
    readonly id: string;
    readonly to: Project;
    readonly threadId: ThreadId;
    readonly bot: BotMessageOrigin;
    readonly senderThreadId?: ThreadId;
    readonly text: string;
  }) =>
    // Queued like a routine run, so it never cuts into a turn in progress.
    threads
      .sendToThread({
        projectId: input.to.id,
        threadId: input.threadId,
        commandId: CommandId.make(input.id),
        messageId: MessageId.make(input.id),
        ...(input.senderThreadId === undefined ? {} : { senderThreadId: input.senderThreadId }),
        bot: input.bot,
        text: input.text,
        attachments: [],
        mode: "queue",
        createdBy: "agent",
        creationSource: "server",
      })
      .pipe(
        Effect.mapError((cause) =>
          familyError("unavailable", `Could not reach ${input.to.title}: ${cause.message}`),
        ),
        Effect.map((sent) => ({ delivery: sent.delivery }) satisfies BotMcpDelivery),
      );

  const postInto = Effect.fn("Bots.postInto")(function* (input: {
    readonly to: Project;
    readonly from: Project;
    readonly relation: BotMessageOrigin["relation"];
    readonly text: string;
    /** The thread the sending turn runs in. */
    readonly fromThreadId: ThreadId;
    /** A background thread's post names that thread; another bot's names the bot. */
    readonly sender?: { readonly threadId: ThreadId; readonly name: string };
  }) {
    const threadId = yield* conversationOf(input.to);
    const senderThreadId = input.sender?.threadId ?? (yield* conversationOf(input.from));
    const { confinedBy } = yield* trust
      .currentTurn(input.fromThreadId)
      .pipe(Effect.mapError((error) => familyError("unavailable", error.message)));
    const id = yield* random
      .uuidV4()
      .pipe(Effect.mapError(() => familyError("unavailable", "Could not send the message.")));
    return yield* send({
      id: `bot-family:${id}`,
      to: input.to,
      threadId,
      senderThreadId,
      bot: {
        projectId: input.from.id,
        name: input.sender?.name ?? input.from.title,
        relation: input.relation,
        ...(confinedBy === null ? {} : { confined: true }),
      },
      text: input.text,
    });
  });

  const postFromMachine: Bots["Service"]["postFromMachine"] = Effect.fn("Bots.postFromMachine")(
    function* (input) {
      const to = yield* requireBot(input.toProjectId);
      return yield* send({
        id: input.id,
        to,
        threadId: yield* conversationOf(to),
        bot: {
          ...input.from,
          relation: "peer",
          ...(input.confined === true ? { confined: true } : {}),
          ...(input.undelivered === true ? { undelivered: true } : {}),
        },
        text: input.text,
      });
    },
  );

  const reactToLatestMessage: Bots["Service"]["reactToLatestMessage"] = Effect.fn(
    "Bots.reactToLatestMessage",
  )(function* (input) {
    const bot = yield* requireBot(input.projectId);
    const unavailable = () => familyError("unavailable", "Could not react to the message.");
    const { messages } = yield* threads
      .getThreadRecords(input.threadId, ["messages"], { messageRoles: ["user"] })
      .pipe(Effect.mapError(unavailable));
    const target = latestReactableMessage(messages);
    if (target === undefined) return { reacted: false };
    const id = yield* random.uuidV4().pipe(Effect.mapError(unavailable));
    yield* threads
      .dispatch({
        type: "message.bot-reaction.set",
        commandId: CommandId.make(`bot-reaction:${id}`),
        threadId: input.threadId,
        messageId: target.id,
        bot: { projectId: bot.id, name: bot.title },
        emoji: input.emoji,
      })
      .pipe(Effect.mapError(unavailable));
    return { reacted: true };
  });

  const createChild: Bots["Service"]["createChild"] = Effect.fn("Bots.createChild")(function* <E>(
    input: BotCreateChildInput,
    askUser: (approval: BotChildApproval) => Effect.Effect<boolean, E>,
  ) {
    const parent = yield* requireBot(input.parentProjectId);
    yield* conversationOf(parent);
    if (input.mode === "brief" && input.brief === undefined) {
      return yield* familyError("invalid", "A child started from a brief needs `brief`.");
    }
    // A model switch writes the override, not the record, so the override is the current model.
    const modelSelection =
      input.modelSelection ??
      (yield* settings.getSettings.pipe(
        Effect.mapError(() =>
          familyError("unavailable", `Could not read ${parent.title}'s model.`),
        ),
      )).projectSettingsOverrides[parent.id]?.defaultModelSelection ??
      parent.defaultModelSelection;
    if (modelSelection === null) {
      return yield* familyError("invalid", `${parent.title} has no model for the child to use.`);
    }
    if (parent.canCreateBotsWithoutAsking !== true) {
      const approved = yield* askUser({
        parentName: parent.title,
        childName: input.name,
        mode: input.mode,
        ...(input.mode === "brief" && input.brief !== undefined ? { brief: input.brief } : {}),
      });
      if (!approved) {
        return yield* familyError("declined", `The user declined creating ${input.name}.`);
      }
    }
    return yield* createBot(
      { name: input.name, modelSelection },
      {
        parentBotProjectId: parent.id,
        kickoff:
          input.mode === "brief" && input.brief !== undefined
            ? {
                text: childBriefKickoffText(parent.title, input.name, input.brief),
                senderThreadId: input.fromThreadId,
              }
            : { text: childHatchKickoffText(parent.title, input.name) },
      },
    );
  });

  const childrenOf: Bots["Service"]["childrenOf"] = Effect.fn("Bots.childrenOf")(
    function* (projectId) {
      const shells = yield* projects
        .listShells()
        .pipe(Effect.mapError(() => familyError("unavailable", "Could not read the bots.")));
      return shells.filter((shell) => shell.parentBotProjectId === projectId);
    },
  );

  const readChild: Bots["Service"]["readChild"] = Effect.fn("Bots.readChild")(function* (input) {
    const parent = yield* requireBot(input.parentProjectId);
    const child = yield* requireChild(input.parentProjectId, input.childProjectId);
    const threadId = yield* conversationOf(child);
    const records = yield* threads
      .getThreadRecords(threadId, ["messages"], { messageRoles: ["user", "assistant"] })
      .pipe(Effect.mapError(() => familyError("unavailable", `Could not read ${child.title}.`)));
    const authorOf = (message: (typeof records.messages)[number]): BotFamilyAuthor =>
      message.role === "assistant"
        ? "child"
        : message.routine !== undefined || message.context?.bot?.relation === "background"
          ? "routine"
          : parent.mainThreadId != null && message.senderThreadId === parent.mainThreadId
            ? "you"
            : message.createdBy === "user"
              ? "user"
              : "system";
    return records.messages.slice(-input.limit).map((message): BotFamilyMessage => ({
      author: authorOf(message),
      text:
        message.text.length > READ_TEXT_MAX_CHARS
          ? `${message.text.slice(0, READ_TEXT_MAX_CHARS)}…`
          : message.text,
      createdAt: DateTime.formatIso(message.createdAt),
    }));
  });

  const messageChild: Bots["Service"]["messageChild"] = Effect.fn("Bots.messageChild")(
    function* (input) {
      const parent = yield* requireBot(input.parentProjectId);
      const child = yield* requireChild(input.parentProjectId, input.childProjectId);
      return yield* postInto({
        to: child,
        from: parent,
        relation: "parent",
        text: input.text,
        fromThreadId: input.fromThreadId,
      });
    },
  );

  const reachableFrom: Bots["Service"]["reachableFrom"] = (projectId) =>
    reachableBots(projectId).pipe(Effect.provideService(ProjectService.ProjectService, projects));

  const messageBot: Bots["Service"]["messageBot"] = Effect.fn("Bots.messageBot")(function* (input) {
    const from = yield* requireBot(input.fromProjectId);
    const target = (yield* reachableFrom(from.id)).find(
      (reachable) => reachable.bot.id === input.toProjectId,
    );
    if (target === undefined) {
      return yield* familyError(
        "unrelated",
        "That is not a bot you can reach. list_bots lists the ones you can.",
      );
    }
    const to = yield* requireBot(target.bot.id);
    return yield* postInto({
      to,
      from,
      // What the sender is to the receiver, the reverse of what the receiver is to the sender.
      relation:
        target.relation === "child" ? "parent" : target.relation === "parent" ? "child" : "peer",
      text: input.text,
      fromThreadId: input.fromThreadId,
    });
  });

  const reportToParent: Bots["Service"]["reportToParent"] = Effect.fn("Bots.reportToParent")(
    function* (input) {
      const child = yield* requireBot(input.childProjectId);
      if (child.parentBotProjectId == null) {
        return yield* familyError("not-found", "No bot created you, so there is no parent.");
      }
      const parent = yield* requireBot(child.parentBotProjectId);
      return yield* postInto({
        to: parent,
        from: child,
        relation: "child",
        text: input.text,
        fromThreadId: input.fromThreadId,
      });
    },
  );

  const tellMainConversation: Bots["Service"]["tellMainConversation"] = Effect.fn(
    "Bots.tellMainConversation",
  )(function* (input) {
    const bot = yield* requireBot(input.projectId);
    if (bot.mainThreadId === input.fromThreadId) {
      return yield* familyError(
        "invalid",
        "This is your main conversation already. Answer the user here directly.",
      );
    }
    const from = yield* threads
      .getThreadShell(input.fromThreadId)
      .pipe(
        Effect.mapError(() => familyError("unavailable", "Could not read the calling thread.")),
      );
    if (from === null || from.deletedAt !== null || from.projectId !== bot.id) {
      return yield* familyError(
        "unrelated",
        "Only your own background threads can post into your main conversation.",
      );
    }
    return yield* postInto({
      to: bot,
      from: bot,
      relation: "background",
      text: input.text,
      fromThreadId: from.id,
      sender: { threadId: from.id, name: from.title },
    });
  });

  const tellUser: Bots["Service"]["tellUser"] = Effect.fn("Bots.tellUser")(function* (input) {
    const bot = yield* requireBot(input.projectId);
    if (bot.mainThreadId !== input.threadId) {
      return yield* familyError(
        "invalid",
        "Only your main conversation talks to the user. From a background thread, use tell_main_conversation.",
      );
    }
    return { toldUser: true } as const;
  });

  const moveRoutinesOffConversations: Bots["Service"]["moveRoutinesOffConversations"] = Effect.fn(
    "Bots.moveRoutinesOffConversations",
  )(
    function* () {
      const shells = yield* projects.listShells();
      for (const shell of shells) {
        if (shell.mainThreadId == null) continue;
        yield* routines
          .moveRoutinesOffConversations({ projectId: shell.id, mainThreadId: shell.mainThreadId })
          .pipe(
            Effect.catch((cause) =>
              Effect.logWarning("Could not move the bot's routines off its conversations", {
                projectId: shell.id,
                cause,
              }),
            ),
          );
      }
    },
    Effect.catch((cause) => Effect.logWarning("Could not move bots' routines", { cause })),
  );

  const readBot = Effect.fn("Bots.readBot")(function* (
    operation: BotLifecycleError["operation"],
    projectId: ProjectId,
  ) {
    const project = yield* projects
      .getById(projectId)
      .pipe(Effect.mapError((cause) => new BotLifecycleError({ operation, projectId, cause })));
    if (Option.isNone(project)) return yield* new BotNotFoundError({ projectId });
    return project.value;
  });

  const lifecycleCommandId = Effect.fn("Bots.lifecycleCommandId")(function* (
    operation: BotLifecycleError["operation"],
    projectId: ProjectId,
  ) {
    const id = yield* random
      .uuidV4()
      .pipe(Effect.mapError((cause) => new BotLifecycleError({ operation, projectId, cause })));
    return CommandId.make(`bot-${operation}:${id}`);
  });

  const setArchived = Effect.fn("Bots.setArchived")(function* (
    projectId: ProjectId,
    archived: boolean,
  ) {
    const operation = archived ? "archive" : "unarchive";
    const commandId = yield* lifecycleCommandId(operation, projectId);
    const fail = (cause: unknown) => new BotLifecycleError({ operation, projectId, cause });
    // Pause before hiding and show before resuming, so a failure never leaves a hidden bot running.
    if (archived) yield* routines.pauseForProject(projectId).pipe(Effect.mapError(fail));
    yield* projects.update({ commandId, projectId, archived }).pipe(Effect.mapError(fail));
    if (!archived) yield* routines.resumeForProject(projectId).pipe(Effect.mapError(fail));
  });

  // Descendants too, so a grandchild does not keep running under an archived bot.
  const liveDescendants = Effect.fn("Bots.liveDescendants")(function* (projectId: ProjectId) {
    const found: Array<ProjectId> = [];
    const queue = [projectId];
    const seen = new Set(queue);
    while (queue.length > 0) {
      const children = yield* childrenOf(queue.shift()!).pipe(
        Effect.mapError(
          (cause) => new BotLifecycleError({ operation: "archive", projectId, cause }),
        ),
      );
      for (const child of children) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        queue.push(child.id);
        if (child.archivedAt == null) found.push(child.id);
      }
    }
    return found;
  });

  const archive: Bots["Service"]["archive"] = Effect.fn("Bots.archive")(function* (input) {
    yield* readBot("archive", input.projectId);
    const projectIds = [
      input.projectId,
      ...(input.includeChildren === true ? yield* liveDescendants(input.projectId) : []),
    ];
    yield* Effect.forEach(projectIds, (projectId) => setArchived(projectId, true), {
      discard: true,
    });
    return { projectIds };
  });

  const unarchive: Bots["Service"]["unarchive"] = Effect.fn("Bots.unarchive")(function* (input) {
    yield* readBot("unarchive", input.projectId);
    yield* setArchived(input.projectId, false);
  });

  const isInsideHomeBase = Effect.fn("Bots.isInsideHomeBase")(function* (folder: string) {
    const home = yield* HostProcess.HomeDirectory;
    return BOT_HOME_BASES.some((base) => {
      const relative = path.relative(path.join(home, base), folder);
      return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
    });
  });

  const deleteBot: Bots["Service"]["delete"] = Effect.fn("Bots.delete")(function* (input) {
    const { projectId } = input;
    const project = yield* readBot("delete", projectId);
    const folder = project.workspaceRoot;
    // Refuse before removing anything, so a folder outside a home base never half-deletes the bot.
    if (input.removeHomeFolder === true && !(yield* isInsideHomeBase(folder))) {
      return yield* new BotFolderNotRemovableError({ folder });
    }
    const fail = (cause: unknown) =>
      new BotLifecycleError({ operation: "delete", projectId, cause });
    const commandId = yield* lifecycleCommandId("delete", projectId);
    yield* routines.deleteForProject(projectId).pipe(Effect.mapError(fail));
    yield* projects.delete({ commandId, projectId, force: true }).pipe(Effect.mapError(fail));
    if (input.removeHomeFolder === true) {
      yield* fileSystem
        .remove(folder, { recursive: true })
        .pipe(
          Effect.mapError((cause) => new BotHomeFolderError({ folder, action: "remove", cause })),
        );
    }
  });

  return Bots.of({
    create,
    createChild,
    childrenOf,
    readChild,
    messageChild,
    reachableFrom,
    messageBot,
    postFromMachine,
    reportToParent,
    tellMainConversation,
    tellUser,
    reactToLatestMessage,
    moveRoutinesOffConversations,
    archive,
    unarchive,
    delete: deleteBot,
  });
});

export const layer = Layer.effect(Bots, make);
