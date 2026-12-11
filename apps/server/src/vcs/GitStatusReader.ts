import {
  GitCommandError,
  type VcsPullResult,
  type VcsStatusLocalResult,
  type VcsStatusRemoteResult,
} from "@t3tools/contracts";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as GitVcsDriver from "./GitVcsDriver.ts";
import * as VcsDriverRegistry from "./VcsDriverRegistry.ts";

const STATUS_RESULT_CACHE_TTL = Duration.seconds(1);
const STATUS_RESULT_CACHE_CAPACITY = 2_048;

export class GitStatusReader extends Context.Service<
  GitStatusReader,
  {
    readonly isRepository: (cwd: string) => Effect.Effect<boolean, GitCommandError>;
    readonly localStatus: (input: {
      readonly cwd: string;
    }) => Effect.Effect<VcsStatusLocalResult, GitCommandError>;
    readonly remoteStatus: (
      input: { readonly cwd: string },
      options?: GitVcsDriver.GitRemoteStatusOptions,
    ) => Effect.Effect<VcsStatusRemoteResult | null, GitCommandError>;
    readonly currentBranch: (cwd: string) => Effect.Effect<string | null, GitCommandError>;
    readonly invalidateLocalStatus: (cwd: string) => Effect.Effect<void>;
    readonly invalidateRemoteStatus: (cwd: string) => Effect.Effect<void>;
    readonly invalidateStatus: (cwd: string) => Effect.Effect<void>;
    readonly pullCurrentBranch: (cwd: string) => Effect.Effect<VcsPullResult, GitCommandError>;
  }
>()("boops/vcs/GitStatusReader") {}

const nonRepositoryLocalStatus: VcsStatusLocalResult = {
  isRepo: false,
  hasPrimaryRemote: false,
  isDefaultRef: false,
  refName: null,
  hasWorkingTreeChanges: false,
  workingTree: { files: [], insertions: 0, deletions: 0 },
};

function isNotGitRepositoryError(error: GitCommandError): boolean {
  return error.message.toLowerCase().includes("not a git repository");
}

/** @public */
export const make = Effect.gen(function* () {
  const registry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const fileSystem = yield* FileSystem.FileSystem;

  const cacheKeyOf = (cwd: string) =>
    fileSystem.realPath(cwd).pipe(Effect.orElseSucceed(() => cwd));

  const isRepository = Effect.fn("GitStatusReader.isRepository")(function* (cwd: string) {
    const handle = yield* registry.detect({ cwd }).pipe(
      Effect.mapError(
        (cause) =>
          new GitCommandError({
            operation: "GitStatusReader.isRepository",
            command: "vcs-route",
            cwd,
            detail: "Failed to detect a VCS repository.",
            cause,
          }),
      ),
    );
    return handle?.kind === "git";
  });

  const readLocalStatus = Effect.fn("GitStatusReader.readLocalStatus")(function* (cwd: string) {
    if (!(yield* isRepository(cwd))) return nonRepositoryLocalStatus;
    const details = yield* git
      .statusDetailsLocal(cwd, { includeDivergence: false, includeBranchChanges: true })
      .pipe(Effect.catchIf(isNotGitRepositoryError, () => Effect.succeed(null)));
    if (details === null || !details.isRepo) return nonRepositoryLocalStatus;
    return {
      isRepo: true,
      hasPrimaryRemote: details.hasOriginRemote,
      isDefaultRef: details.isDefaultBranch,
      refName: details.branch,
      hasWorkingTreeChanges: details.hasWorkingTreeChanges,
      workingTree: details.workingTree,
      ...(details.branchChanges ? { branchChanges: details.branchChanges } : {}),
    } satisfies VcsStatusLocalResult;
  });

  const readRemoteStatus = Effect.fn("GitStatusReader.readRemoteStatus")(function* (
    cwd: string,
    options?: GitVcsDriver.GitRemoteStatusOptions,
  ) {
    if (!(yield* isRepository(cwd))) return null;
    const details = yield* git
      .statusDetailsRemote(cwd, options)
      .pipe(Effect.catchIf(isNotGitRepositoryError, () => Effect.succeed(null)));
    if (details === null || !details.isRepo) return null;
    return {
      hasUpstream: details.hasUpstream,
      aheadCount: details.aheadCount,
      behindCount: details.behindCount,
      aheadOfDefaultCount: details.aheadOfDefaultCount,
      pr: null,
    } satisfies VcsStatusRemoteResult;
  });

  const cacheOptions = {
    capacity: STATUS_RESULT_CACHE_CAPACITY,
    timeToLive: (exit: Exit.Exit<unknown, unknown>) =>
      Exit.isSuccess(exit) ? STATUS_RESULT_CACHE_TTL : Duration.zero,
  };
  const localCache = yield* Cache.makeWith(readLocalStatus, cacheOptions);
  const remoteCache = yield* Cache.makeWith((cwd: string) => readRemoteStatus(cwd), cacheOptions);

  const invalidateLocalStatus = (cwd: string) =>
    cacheKeyOf(cwd).pipe(Effect.flatMap((key) => Cache.invalidate(localCache, key)));
  const invalidateRemoteStatus = (cwd: string) =>
    cacheKeyOf(cwd).pipe(Effect.flatMap((key) => Cache.invalidate(remoteCache, key)));

  return GitStatusReader.of({
    isRepository,
    localStatus: Effect.fn("GitStatusReader.localStatus")(function* (input) {
      return yield* Cache.get(localCache, yield* cacheKeyOf(input.cwd));
    }),
    remoteStatus: Effect.fn("GitStatusReader.remoteStatus")(function* (input, options) {
      const key = yield* cacheKeyOf(input.cwd);
      return options?.refreshUpstream === false
        ? yield* readRemoteStatus(key, options)
        : yield* Cache.get(remoteCache, key);
    }),
    currentBranch: Effect.fn("GitStatusReader.currentBranch")(function* (cwd) {
      if (!(yield* isRepository(cwd))) return null;
      const result = yield* git.execute({
        operation: "GitStatusReader.currentBranch",
        cwd,
        args: ["symbolic-ref", "--quiet", "HEAD"],
        allowNonZeroExit: true,
        timeoutMs: 5_000,
      });
      if (result.exitCode === 0) {
        return result.stdout.trim().replace(/^refs\/heads\//, "") || null;
      }
      if (result.exitCode === 1) return null;
      return yield* new GitCommandError({
        operation: "GitStatusReader.currentBranch",
        command: "git symbolic-ref",
        cwd,
        argumentCount: 3,
        ...(result.exitCode === null ? {} : { exitCode: result.exitCode }),
        stdoutLength: result.stdout.length,
        stderrLength: result.stderr.length,
        detail: "Failed to read the checked-out branch.",
      });
    }),
    invalidateLocalStatus,
    invalidateRemoteStatus,
    invalidateStatus: Effect.fn("GitStatusReader.invalidateStatus")(function* (cwd) {
      yield* invalidateLocalStatus(cwd);
      yield* invalidateRemoteStatus(cwd);
    }),
    pullCurrentBranch: git.pullCurrentBranch,
  });
});

export const layer = Layer.effect(GitStatusReader, make);
