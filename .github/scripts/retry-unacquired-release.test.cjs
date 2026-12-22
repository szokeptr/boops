const assert = require("node:assert/strict");
const test = require("node:test");
const { MAX_ATTEMPTS, retryUnacquiredRelease } = require("./retry-unacquired-release.cjs");

const NOT_ACQUIRED =
  "The job was not acquired by Runner of type hosted even after multiple attempts";
const passed = { id: 1, name: "Release tests", conclusion: "success", runner_id: 7, steps: [{}] };
const skipped = { id: 2, name: "Publish GitHub Release", conclusion: "skipped", steps: [] };
const unacquired = {
  id: 3,
  name: "Build macOS arm64",
  conclusion: "cancelled",
  runner_id: 0,
  steps: [],
};
const broken = { id: 4, name: "Build macOS x64", conclusion: "failure", runner_id: 8, steps: [{}] };
const stopped = {
  id: 5,
  name: "Build macOS x64",
  conclusion: "cancelled",
  runner_id: 0,
  steps: [],
};

const starved = { conclusion: "failure", jobs: [passed, unacquired, skipped] };
const published = { conclusion: "success", jobs: [passed] };

// `attempts` holds how each successive attempt ends; every rerun advances one,
// after one poll that still shows the old attempt and one that shows it running.
async function watch({ attempts, title = "Release nightly", newerRuns = [], releases = [] }) {
  let attempt = 1;
  let transition = [];
  let polls = 0;
  const reruns = [];
  const failures = [];
  const at = (number, status = "completed") => ({
    id: 99,
    workflow_id: 5,
    run_number: 200,
    display_title: title,
    run_attempt: number,
    status,
    conclusion: status === "completed" ? attempts[number - 1].conclusion : null,
  });
  const rest = {
    actions: {
      getWorkflowRun: async () => ({ data: transition.shift() ?? at(attempt) }),
      listJobsForWorkflowRunAttempt: ({ attempt_number }) => attempts[attempt_number - 1].jobs,
      listWorkflowRuns: async () => ({
        data: { workflow_runs: [at(attempt), ...(newerRuns[polls] ?? [])] },
      }),
      reRunWorkflowFailedJobs: async ({ run_id }) => {
        reruns.push(run_id);
        transition = [at(attempt), at(attempt + 1, "in_progress")];
        attempt += 1;
      },
    },
    checks: {
      listAnnotations: ({ check_run_id }) =>
        check_run_id === unacquired.id
          ? [{ message: "Longer queue times." }, { message: NOT_ACQUIRED }]
          : [{ message: "The run was canceled by @someone." }],
    },
    repos: { listReleases: async () => ({ data: releases }) },
  };
  await retryUnacquiredRelease({
    github: { rest, paginate: async (method, params) => method(params) },
    context: { repo: { owner: "example", repo: "app" } },
    core: { notice() {}, setFailed: (message) => failures.push(message) },
    runId: 99,
    sleep: async () => {
      polls += 1;
    },
  });
  return { reruns: reruns.length, failures: failures.length, polls };
}

const nightly = (number, draft = false) => ({
  tag_name: `v0.1.9-nightly.20261223.${number}`,
  draft,
});

for (const [name, input, reruns] of [
  ["retries until a runner picks the job up", { attempts: [starved, starved, published] }, 2],
  ["leaves a successful release alone", { attempts: [published] }, 0],
  ["leaves a cancelled release alone", { attempts: [{ ...starved, conclusion: "cancelled" }] }, 0],
  [
    "does not retry when another job genuinely failed",
    { attempts: [{ conclusion: "failure", jobs: [unacquired, broken] }] },
    0,
  ],
  [
    "does not retry a job cancelled for another reason",
    { attempts: [{ conclusion: "failure", jobs: [stopped] }] },
    0,
  ],
  [
    "stops when a retry genuinely fails",
    { attempts: [starved, { conclusion: "failure", jobs: [passed, broken] }] },
    1,
  ],
  [
    "does not publish over a newer nightly",
    { attempts: [starved], releases: [nightly(199), nightly(201)] },
    0,
  ],
  [
    "ignores older and draft nightlies",
    { attempts: [starved, published], releases: [nightly(199), nightly(201, true)] },
    1,
  ],
  [
    "retries a stable release after a newer nightly",
    { attempts: [starved, published], title: "Release stable", releases: [nightly(201)] },
    1,
  ],
]) {
  test(name, async () => {
    const result = await watch(input);
    assert.equal(result.reruns, reruns);
    assert.equal(result.failures, 0);
  });
}

test("gives up, and fails, after the last attempt", async () => {
  const result = await watch({ attempts: Array.from({ length: MAX_ATTEMPTS }, () => starved) });
  assert.equal(result.reruns, MAX_ATTEMPTS - 1);
  assert.equal(result.failures, 1);
});

test("waits for a newer release run before retrying", async () => {
  const newer = { run_number: 201, status: "in_progress" };
  const result = await watch({ attempts: [starved, published], newerRuns: [[newer], [newer]] });
  assert.equal(result.reruns, 1);
  assert.equal(result.polls, 5);
});
