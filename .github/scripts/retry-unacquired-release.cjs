const MAX_ATTEMPTS = 4;
const POLL_MS = 60 * 1000;
const NOT_ACQUIRED = /^The job was not acquired by Runner/;

const nightlyRunNumber = (tag) => Number(/-nightly\.\d{8}\.(\d+)$/.exec(tag)?.[1] ?? 0);

// GitHub cancels a job it finds no runner for, and only the job's annotation says so.
async function wasNeverAcquired({ github, repo, job }) {
  if (job.conclusion !== "cancelled" || job.runner_id || job.steps?.length) return false;
  const annotations = await github.paginate(github.rest.checks.listAnnotations, {
    ...repo,
    check_run_id: job.id,
    per_page: 100,
  });
  return annotations.some(({ message }) => NOT_ACQUIRED.test(message ?? ""));
}

async function isSuperseded({ github, repo, run }) {
  if (run.display_title !== "Release nightly") return false;
  const { data: releases } = await github.rest.repos.listReleases({ ...repo, per_page: 30 });
  return releases.some(
    (release) => !release.draft && nightlyRunNumber(release.tag_name) > run.run_number,
  );
}

// What to do with the run as it stands: `wait`, `rerun`, or stop with a reason.
async function decide({ github, repo, run }) {
  if (run.status !== "completed") return { action: "wait" };
  if (run.conclusion !== "failure") return { action: "stop", reason: `it ended ${run.conclusion}` };

  const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt, {
    ...repo,
    run_id: run.id,
    attempt_number: run.run_attempt,
    per_page: 100,
  });
  const failed = jobs.filter(
    ({ conclusion }) => conclusion !== "success" && conclusion !== "skipped",
  );
  if (failed.length === 0) return { action: "stop", reason: "no job failed" };
  for (const job of failed) {
    if (!(await wasNeverAcquired({ github, repo, job }))) {
      return { action: "stop", reason: `${job.name} did not fail for lack of a runner` };
    }
  }
  if (run.run_attempt >= MAX_ATTEMPTS) {
    return { action: "stop", reason: `no runner in ${MAX_ATTEMPTS} attempts`, exhausted: true };
  }

  // A rerun queues behind newer releases, so let those finish before checking
  // whether one shipped; otherwise the older build would publish on top of it.
  const { data } = await github.rest.actions.listWorkflowRuns({
    ...repo,
    workflow_id: run.workflow_id,
    per_page: 50,
  });
  const newer = data.workflow_runs.some(
    (other) => other.run_number > run.run_number && other.status !== "completed",
  );
  if (newer) return { action: "wait" };
  if (await isSuperseded({ github, repo, run })) {
    return { action: "stop", reason: "a newer nightly is already published" };
  }
  return { action: "rerun", jobs: failed.map(({ name }) => name) };
}

// Watches the run to its end instead of relying on a `workflow_run` event per
// attempt: GitHub documents that GITHUB_TOKEN activity starts no new workflows.
async function retryUnacquiredRelease({
  github,
  context,
  core,
  runId,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const repo = context.repo;
  let rerunAttempt = 0;
  for (;;) {
    const { data: run } = await github.rest.actions.getWorkflowRun({ ...repo, run_id: runId });
    // The run still reports its finished attempt for a moment after a rerun starts.
    const decision =
      run.run_attempt <= rerunAttempt ? { action: "wait" } : await decide({ github, repo, run });

    if (decision.action === "stop") {
      const message = `Release run ${run.run_number} attempt ${run.run_attempt}: not retrying, ${decision.reason}.`;
      if (decision.exhausted) core.setFailed(message);
      else core.notice(message);
      return;
    }
    if (decision.action === "rerun") {
      core.notice(
        `Release run ${run.run_number} attempt ${run.run_attempt}: no runner for ${decision.jobs.join(", ")}. Retrying.`,
      );
      await github.rest.actions.reRunWorkflowFailedJobs({ ...repo, run_id: runId });
      rerunAttempt = run.run_attempt;
    }
    await sleep(POLL_MS);
  }
}

module.exports = { MAX_ATTEMPTS, retryUnacquiredRelease };
