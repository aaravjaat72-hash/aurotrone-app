#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { AUROTRONE_BUILD_MIN_MEMORY_MIB } from "./taskbox-routing-policy.mts";
import { isRecord } from "./lib/record-shared.mjs";
import {
  buildTaskboxGateCommand,
  taskboxGatePlanDigest,
  TASKBOX_GATE_CHECK_NAME,
  formatTaskboxGateCheckSummary,
  validateTaskboxGatePlan,
  validateForwardAncestry,
} from "./pr-lib/taskbox-gate-contract.mjs";
import { buildTaskboxGateTransport, executeTaskbox } from "./pr-lib/taskbox-gate-transport.mts";

export { appendTaskboxOutputTail } from "./pr-lib/taskbox-gate-transport.mts";

const REPOSITORY = "aurotrone/aurotrone";
const ORGANIZATION = "aurotrone";
const WORKFLOW = ".github/workflows/pr-taskbox-gate-publisher.yml";
const BOOTSTRAP_PATH = "scripts/taskbox-untrusted-bootstrap.sh";
const CHECK_NAME = TASKBOX_GATE_CHECK_NAME;
const CHECK_APP_ID = 15368;
const SHA_PATTERN = /^[0-9a-f]{40}$/u;
const RUN_ID_PATTERN = /^run_[a-z0-9]+$/u;
const LEASE_ID_PATTERN = /^cbx_[a-z0-9]+$/u;
const MAX_PROOF_AGE_MS = 2 * 60 * 60 * 1000;
const EXPECTED_MARKERS = [
  "AUROTRONE_TASKBOX_GATE_VERSION=1",
  "AUROTRONE_TASKBOX_GATE_MODE=remote_taskbox_aws",
  "AUROTRONE_TASKBOX_GATE_STAGE=build:ok",
  "AUROTRONE_TASKBOX_GATE_STAGE=check:ok",
  "AUROTRONE_TASKBOX_GATE_STAGE=test:ok",
  "AUROTRONE_TASKBOX_GATE_RESULT=success",
];

function requiredString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} is required`);
  }
  return value;
}

function requiredPositiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
  return number;
}

function record(value, label) {
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

function assertExactKeys(value, expected, label) {
  const input = record(value, label);
  const actual = Object.keys(input).toSorted((a, b) => a.localeCompare(b));
  const wanted = [...expected].toSorted((a, b) => a.localeCompare(b));
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    throw new Error(`${label} keys must be exactly: ${wanted.join(", ")}`);
  }
  return input;
}

function requiredEnv(env, name) {
  return requiredString(env[name], name);
}

export { buildTaskboxGateCommand };

export function validatePublisherRequest(event, env) {
  if (requiredEnv(env, "GITHUB_REPOSITORY") !== REPOSITORY) {
    throw new Error(`Taskbox gate publisher requires repository ${REPOSITORY}`);
  }
  if (requiredEnv(env, "GITHUB_EVENT_NAME") !== "workflow_dispatch") {
    throw new Error("Taskbox gate publisher requires workflow_dispatch");
  }
  if (requiredEnv(env, "GITHUB_REF") !== "refs/heads/main") {
    throw new Error("Taskbox gate publisher must run from refs/heads/main");
  }
  const workflowSha = requiredEnv(env, "GITHUB_WORKFLOW_SHA");
  if (!SHA_PATTERN.test(workflowSha) || workflowSha !== requiredEnv(env, "GITHUB_SHA")) {
    throw new Error("Taskbox gate publisher requires one exact trusted workflow SHA");
  }
  const expectedWorkflowRef = `${REPOSITORY}/${WORKFLOW}@refs/heads/main`;
  if (requiredEnv(env, "GITHUB_WORKFLOW_REF") !== expectedWorkflowRef) {
    throw new Error(`Taskbox gate publisher requires ${expectedWorkflowRef}`);
  }
  const actor = requiredEnv(env, "GITHUB_ACTOR");
  if (actor !== requiredEnv(env, "GITHUB_TRIGGERING_ACTOR")) {
    throw new Error("Taskbox gate publisher actor must match the triggering actor");
  }
  const inputs = assertExactKeys(
    record(event, "workflow event").inputs,
    ["base_sha", "head_sha", "pr_number"],
    "workflow inputs",
  );
  const context = {
    actor,
    baseSha: requiredString(inputs.base_sha, "base_sha"),
    headSha: requiredString(inputs.head_sha, "head_sha"),
    prNumber: requiredPositiveInteger(inputs.pr_number, "pr_number"),
    repository: REPOSITORY,
    workflowSha,
  };
  if (!SHA_PATTERN.test(context.baseSha) || !SHA_PATTERN.test(context.headSha)) {
    throw new Error("base_sha and head_sha must be exactly 40 lowercase hex characters");
  }
  return context;
}

function validatePullRequest(value, context) {
  const pull = record(value, "pull request");
  const head = record(pull.head, "pull request.head");
  const base = record(pull.base, "pull request.base");
  if (pull.number !== context.prNumber || pull.state !== "open") {
    throw new Error("gate target must be the requested open pull request");
  }
  if (
    base.sha !== context.baseSha ||
    head.sha !== context.headSha ||
    record(head.repo, "pull request.head.repo").full_name !== REPOSITORY
  ) {
    throw new Error("pull request exact base, head, or head repository does not match");
  }
  if (base.ref !== "main" || record(base.repo, "pull request.base.repo").full_name !== REPOSITORY) {
    throw new Error("pull request base must be aurotrone/aurotrone main");
  }
}

function validateActiveAdminMembership(value, actor) {
  const membership = record(value, "organization membership");
  if (
    membership.state !== "active" ||
    membership.role !== "admin" ||
    record(membership.user, "organization membership.user").login !== actor
  ) {
    throw new Error(`actor ${actor} is not an active ${ORGANIZATION} organization admin`);
  }
}

function parseProtectedMainRef(value) {
  const ref = record(value, "main ref");
  const mainSha = requiredString(record(ref.object, "main ref.object").sha, "main ref SHA");
  if (ref.ref !== "refs/heads/main" || !SHA_PATTERN.test(mainSha)) {
    throw new Error("protected main ref is malformed");
  }
  return mainSha;
}

async function validateCurrentProtectedMain(github, workflowSha) {
  const mainPath = `/repos/${REPOSITORY}/git/ref/heads/main`;
  const mainSha = parseProtectedMainRef(await github.request("GET", mainPath));
  validateForwardAncestry(
    await github.request("GET", `/repos/${REPOSITORY}/compare/${workflowSha}...${mainSha}`),
    { baseSha: workflowSha, headSha: mainSha },
    "protected main",
  );
  if (parseProtectedMainRef(await github.request("GET", mainPath)) !== mainSha) {
    throw new Error("protected main moved during Taskbox authority validation");
  }
  return { mainSha, workflowSha };
}

function parseTime(value, label) {
  const timestamp = Date.parse(requiredString(value, label));
  if (!Number.isFinite(timestamp)) {
    throw new Error(`${label} must be an ISO timestamp`);
  }
  return timestamp;
}

function validateServicePrincipal(value) {
  const principal = record(value, "Taskbox service principal");
  const allowedKeys = new Set(["admin", "auth", "org", "owner", "tokenExpiresAt"]);
  if (
    Object.keys(principal).some((key) => !allowedKeys.has(key)) ||
    principal.auth !== "bearer" ||
    principal.org !== ORGANIZATION ||
    principal.admin !== false ||
    (principal.tokenExpiresAt !== undefined && typeof principal.tokenExpiresAt !== "string")
  ) {
    throw new Error("Taskbox coordinator did not resolve the expected service principal");
  }
  return {
    auth: principal.auth,
    org: principal.org,
    owner: requiredString(principal.owner, "Taskbox service principal owner"),
  };
}

function validateTaskboxConfig(value, coordinator) {
  const config = record(value, "Taskbox resolved config");
  if (
    config.coordinator !== coordinator ||
    record(config.aws, "Taskbox resolved config.aws").instanceProfile !== ""
  ) {
    throw new Error("Taskbox AWS gate requires the trusted coordinator and no instance profile");
  }
}

function parseTaskboxTiming(result, expectedLabel) {
  const timing = result.stderr
    .trimEnd()
    .split("\n")
    .toReversed()
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return undefined;
      }
    })
    .find((value) => isRecord(value) && value.provider === "aws");
  const report = record(timing, "Taskbox timing report");
  if (
    report.provider !== "aws" ||
    report.label !== expectedLabel ||
    !RUN_ID_PATTERN.test(report.runId) ||
    !LEASE_ID_PATTERN.test(report.leaseId)
  ) {
    throw new Error("Taskbox timing report does not identify the requested AWS proof");
  }
  return report;
}

function validateCleanupProof(value, context, principal) {
  const lease = record(record(value, "Taskbox lease response").lease, "Taskbox lease");
  if (
    lease.id !== context.leaseId ||
    lease.owner !== principal.owner ||
    lease.org !== principal.org ||
    lease.provider !== "aws" ||
    lease.state !== "released" ||
    lease.cleanupStatus !== "complete" ||
    typeof lease.cleanupCompletedAt !== "string" ||
    !Number.isFinite(Date.parse(lease.cleanupCompletedAt)) ||
    lease.host !== "" ||
    lease.tailscale ||
    lease.sshHostKey ||
    lease.providerAccessExpiresAt ||
    lease.cleanupStartedAt ||
    lease.cleanupClaimExpiresAt ||
    lease.cleanupFailedAt ||
    lease.cleanupAttempts ||
    lease.cleanupError ||
    lease.cleanupRetryAt ||
    lease.providerKeyCleanupPending ||
    lease.providerKeyCleanupID ||
    lease.provisioningRequestStartedAt ||
    lease.provisioningPhase ||
    lease.provisioningResourceMayExist ||
    lease.provisioningFailureRetryable ||
    lease.releaseDeletesServer === false
  ) {
    throw new Error("Taskbox exact-lease cleanup is not confirmed");
  }
}

function sanitizedTaskboxEnvironment(env, home) {
  const sanitized = {
    CI: "1",
    TASKBOX_COORDINATOR: requiredEnv(env, "TASKBOX_COORDINATOR"),
    TASKBOX_COORDINATOR_TOKEN: requiredEnv(env, "TASKBOX_COORDINATOR_TOKEN"),
    TASKBOX_ENV_ALLOW: "CI",
    HOME: home,
    LANG: env.LANG ?? "C.UTF-8",
    NO_COLOR: "1",
    PATH: requiredEnv(env, "PATH"),
    TMPDIR: env.RUNNER_TEMP ?? env.TMPDIR ?? tmpdir(),
  };
  const accessClientId = env.TASKBOX_ACCESS_CLIENT_ID ?? "";
  const accessClientSecret = env.TASKBOX_ACCESS_CLIENT_SECRET ?? "";
  if (Boolean(accessClientId) !== Boolean(accessClientSecret)) {
    throw new Error("Taskbox Access client id and secret must be provided together");
  }
  if (accessClientId) {
    sanitized.TASKBOX_ACCESS_CLIENT_ID = accessClientId;
    sanitized.TASKBOX_ACCESS_CLIENT_SECRET = accessClientSecret;
  }
  return sanitized;
}

function buildTaskboxRunArgs(context, transport, minMemoryMiB) {
  const label = `aurotrone-pr-gate:${context.prNumber}:${context.baseSha}:${context.headSha}`;
  const args =
    `run --provider aws --target linux --class standard --min-memory-mib ${minMemoryMiB} ` +
    `--market on-demand --network public ` +
    `--tailscale=false --no-hydrate --fresh-pr ${REPOSITORY}#${context.prNumber} ` +
    `--idle-timeout 90m --ttl 240m --stop-after always --timing-json --label ${label} ` +
    `--script-stdin --`;
  return {
    args: [...args.split(" "), ...transport.args],
    label,
  };
}

export function validateBrokerProof({ bootstrap, context, events, log, now, principal, run }) {
  const proof = record(run, "Taskbox run");
  const plan = validateTaskboxGatePlan(context.plan);
  if (plan.baseSha !== context.baseSha || plan.headSha !== context.headSha) {
    throw new Error("Taskbox run plan does not bind the requested base and head");
  }
  const bootstrapSha256 = createHash("sha256").update(bootstrap).digest("hex");
  const transport = buildTaskboxGateTransport({
    bootstrap,
    command: buildTaskboxGateCommand(plan, bootstrapSha256),
    headSha: context.headSha,
  });
  const expectedCommand = ["--script-stdin", ...transport.args];
  const leaseIds = new Set([
    proof.leaseID,
    ...(Array.isArray(proof.leaseIDs) ? proof.leaseIDs : []),
  ]);
  if (
    proof.id !== context.runId ||
    proof.owner !== principal.owner ||
    proof.org !== principal.org ||
    proof.provider !== "aws" ||
    proof.target !== "linux" ||
    proof.state !== "succeeded" ||
    (proof.phase !== "released" && proof.phase !== "cleanup") ||
    proof.exitCode !== 0 ||
    proof.logTruncated !== false ||
    !leaseIds.has(context.leaseId)
  ) {
    throw new Error(
      "Taskbox run identity, ownership, provider, lifecycle, or result does not match",
    );
  }
  if (
    proof.label !== `aurotrone-pr-gate:${context.prNumber}:${context.baseSha}:${context.headSha}`
  ) {
    throw new Error("Taskbox run label does not bind the requested PR, base, and exact head");
  }
  if (
    !Array.isArray(proof.command) ||
    JSON.stringify(proof.command) !== JSON.stringify(expectedCommand)
  ) {
    throw new Error("Taskbox run command does not match the canonical exact-head gate");
  }
  const startedAt = parseTime(proof.startedAt, "Taskbox run startedAt");
  const endedAt = parseTime(proof.endedAt, "Taskbox run endedAt");
  if (startedAt > endedAt || endedAt > now || now - endedAt > MAX_PROOF_AGE_MS) {
    throw new Error("Taskbox run is not a fresh completed proof");
  }
  if (!Array.isArray(events) || events.length === 0 || proof.eventCount !== events.length) {
    throw new Error("Taskbox events are missing or incomplete");
  }
  const expectedUpload = transport.uploadPath;
  const eventTypes = [];
  for (const [index, value] of events.entries()) {
    const event = record(value, `Taskbox event ${index + 1}`);
    const eventType = requiredString(event.type, `Taskbox event ${index + 1} type`);
    if (event.runID !== context.runId || event.seq !== index + 1) {
      throw new Error("Taskbox event sequence or run identity does not match");
    }
    eventTypes.push(eventType);
    if (eventType === "run.failed" || eventType.endsWith(".failed")) {
      throw new Error(`Taskbox proof contains failed event ${eventType}`);
    }
    if (eventType === "script.uploaded" && event.message !== expectedUpload) {
      throw new Error(
        "Taskbox uploaded launcher hash does not match the canonical exact-head gate",
      );
    }
    if (eventType === "lease.created") {
      if (
        event.leaseID !== context.leaseId ||
        event.provider !== "aws" ||
        event.target !== "linux"
      ) {
        throw new Error("Taskbox lease event does not match AWS/Linux proof");
      }
    }
    if (eventType === "command.finished" && event.exitCode !== 0) {
      throw new Error("Taskbox command event did not finish successfully");
    }
    if (
      eventType === "lease.released" &&
      ((event.leaseID !== undefined && event.leaseID !== context.leaseId) ||
        (event.phase !== "released" && event.phase !== "cleanup"))
    ) {
      throw new Error("Taskbox terminal lease event identity or phase does not match");
    }
  }
  const requiredOrder = [
    "run.started",
    "lease.created",
    "script.uploaded",
    "command.started",
    "command.finished",
    "lease.released",
  ];
  let priorIndex = -1;
  for (const type of requiredOrder) {
    const index = eventTypes.indexOf(type);
    if (index < 0) {
      throw new Error(`Taskbox proof is missing ${type}`);
    }
    if (index <= priorIndex) {
      throw new Error(`Taskbox proof event order is invalid at ${type}`);
    }
    priorIndex = index;
  }
  if (typeof log !== "string") {
    throw new Error("Taskbox retained log must be a string");
  }
  if (log.length > 0) {
    for (const marker of [
      ...EXPECTED_MARKERS,
      `AUROTRONE_TASKBOX_GATE_BASE=${context.baseSha}`,
      `AUROTRONE_TASKBOX_GATE_HEAD=${context.headSha}`,
      `AUROTRONE_TASKBOX_GATE_PLAN_SHA256=${taskboxGatePlanDigest(plan)}`,
      `AUROTRONE_TASKBOX_GATE_TARGET_COUNT=${plan.targets.length}`,
      `AUROTRONE_TASKBOX_BOOTSTRAP_SHA256=${bootstrapSha256}`,
    ]) {
      if (log.split(marker).length !== 2) {
        throw new Error(`Taskbox retained log must contain exactly one ${marker} marker`);
      }
    }
  }
}

async function resolvePlanInDetachedWorktree(context) {
  const { resolveTaskboxGatePlan } = await import("./pr-lib/taskbox-gate-plan.mts");
  const tempRoot = mkdtempSync(path.join(tmpdir(), "aurotrone-taskbox-gate-plan-"));
  const worktree = path.join(tempRoot, "head");
  try {
    execFileSync("git", ["fetch", "--no-tags", "origin", context.headSha], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    execFileSync("git", ["worktree", "add", "--detach", worktree, context.headSha], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    return resolveTaskboxGatePlan({
      baseSha: context.baseSha,
      cwd: worktree,
      headSha: context.headSha,
    });
  } finally {
    try {
      if (existsSync(worktree)) {
        execFileSync("git", ["worktree", "remove", "--force", worktree], {
          stdio: ["ignore", "ignore", "ignore"],
        });
      }
    } finally {
      rmSync(tempRoot, { force: true, recursive: true });
    }
  }
}

/** @type {(context: Parameters<typeof resolvePlanInDetachedWorktree>[0]) => Awaited<ReturnType<typeof resolvePlanInDetachedWorktree>> | ReturnType<typeof resolvePlanInDetachedWorktree>} */
const defaultResolvePlan = resolvePlanInDetachedWorktree;

export async function runPublisher({
  phase,
  broker,
  clock = Date.now,
  event,
  github,
  organization,
  env,
  resolvePlan = defaultResolvePlan,
  runTaskbox = executeTaskbox,
}) {
  if (phase !== "proof" && phase !== "publish") {
    throw new Error("Taskbox gate publisher requires --proof or --publish");
  }
  const context = validatePublisherRequest(event, env);
  const outputPath = phase === "proof" ? requiredEnv(env, "GITHUB_OUTPUT") : "";
  if (phase === "publish") {
    context.runId = requiredEnv(env, "TASKBOX_PROOF_RUN_ID");
    context.leaseId = requiredEnv(env, "TASKBOX_PROOF_LEASE_ID");
    if (!RUN_ID_PATTERN.test(context.runId) || !LEASE_ID_PATTERN.test(context.leaseId)) {
      throw new Error("Taskbox proof step outputs must be exact run and lease IDs");
    }
  }
  const bootstrap = readFileSync(BOOTSTRAP_PATH, "utf8");
  const localBootstrapHash = createHash("sha256").update(bootstrap).digest("hex");
  validateActiveAdminMembership(
    await organization.request(
      "GET",
      `/orgs/${ORGANIZATION}/memberships/${encodeURIComponent(context.actor)}`,
    ),
    context.actor,
  );
  validatePullRequest(
    await github.request("GET", `/repos/${REPOSITORY}/pulls/${context.prNumber}`),
    context,
  );
  validateForwardAncestry(
    await github.request(
      "GET",
      `/repos/${REPOSITORY}/compare/${context.baseSha}...${context.workflowSha}`,
    ),
    { baseSha: context.baseSha, headSha: context.workflowSha },
    "pull request base ancestry",
  );
  await validateCurrentProtectedMain(github, context.workflowSha);
  context.plan = await Promise.resolve(resolvePlan(context));
  if (context.plan.baseSha !== context.baseSha || context.plan.headSha !== context.headSha) {
    throw new Error("Taskbox gate plan does not bind the requested base and head");
  }
  const principal = validateServicePrincipal(await broker.request("/v1/whoami"));
  async function verifyWorkload() {
    const runResponse = record(
      await broker.request(`/v1/runs/${context.runId}`),
      "Taskbox run response",
    );
    const eventsResponse = record(
      await broker.request(`/v1/runs/${context.runId}/events?limit=500`),
      "Taskbox events response",
    );
    validateBrokerProof({
      bootstrap,
      context,
      events: eventsResponse.events,
      log: await broker.request(`/v1/runs/${context.runId}/logs`, { text: true }),
      now: clock(),
      principal,
      run: runResponse.run,
    });
  }
  async function verifyCleanup() {
    validateCleanupProof(await broker.request(`/v1/leases/${context.leaseId}`), context, principal);
  }
  if (phase === "proof") {
    const taskboxBin = requiredEnv(env, "TASKBOX_BIN");
    const taskboxHome = mkdtempSync(path.join(tmpdir(), "aurotrone-taskbox-publisher-"));
    let runAttempted = false;
    let cleanupConfirmed = false;
    try {
      const taskboxEnv = sanitizedTaskboxEnvironment(env, taskboxHome);
      const configResult = await runTaskbox({
        args: ["config", "show", "--provider", "aws", "--json"],
        bin: taskboxBin,
        env: taskboxEnv,
      });
      if (configResult.exitCode !== 0) {
        throw new Error(`Taskbox config resolution failed with exit code ${configResult.exitCode}`);
      }
      const config = JSON.parse(configResult.stdout);
      validateTaskboxConfig(config, requiredEnv(env, "TASKBOX_COORDINATOR"));
      const transport = buildTaskboxGateTransport({
        bootstrap,
        command: buildTaskboxGateCommand(context.plan, localBootstrapHash),
        headSha: context.headSha,
      });
      const { args, label } = buildTaskboxRunArgs(
        context,
        transport,
        Math.max(AUROTRONE_BUILD_MIN_MEMORY_MIB, config.capacity?.minMemoryMiB ?? 0),
      );
      runAttempted = true;
      const result = await runTaskbox({
        args,
        bin: taskboxBin,
        env: taskboxEnv,
        input: transport.input,
        stream: true,
      });
      const timing = parseTaskboxTiming(result, label);
      context.runId = timing.runId;
      context.leaseId = timing.leaseId;
      if (result.exitCode !== 0 || timing.runStatus !== "succeeded" || timing.exitCode !== 0) {
        throw new Error(`Taskbox AWS command failed with exit code ${result.exitCode}`);
      }
      await verifyWorkload();
      const stopped = await runTaskbox({
        args: ["stop", "--provider", "aws", "--id", context.leaseId, "--wait"],
        bin: taskboxBin,
        env: taskboxEnv,
      });
      if (
        stopped.exitCode !== 0 ||
        !stopped.stderr
          .split("\n")
          .some((line) => line.startsWith(`released lease=${context.leaseId} server=`))
      ) {
        throw new Error(
          `Taskbox blocking stop did not confirm cleanup (exit code ${stopped.exitCode})`,
        );
      }
      await verifyCleanup();
      cleanupConfirmed = true;
    } catch (error) {
      if (runAttempted && !cleanupConfirmed) {
        const identity = context.leaseId
          ? `run=${context.runId} lease=${context.leaseId}; with HOME set to ${taskboxHome} and the same coordinator credentials, retry taskbox stop --provider aws --id ${context.leaseId} --wait`
          : "inspect the retained Taskbox home to recover the run and lease IDs before retrying stop";
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`${message}; recovery home retained at ${taskboxHome}; ${identity}`, {
          cause: error,
        });
      }
      throw error;
    } finally {
      if (!runAttempted || cleanupConfirmed) {
        rmSync(taskboxHome, { force: true, recursive: true });
      }
    }
    appendFileSync(outputPath, `run_id=${context.runId}\nlease_id=${context.leaseId}\n`);
    return { checkId: null, context };
  }
  await verifyWorkload();
  await verifyCleanup();
  validatePullRequest(
    await github.request("GET", `/repos/${REPOSITORY}/pulls/${context.prNumber}`),
    context,
  );
  validateActiveAdminMembership(
    await organization.request(
      "GET",
      `/orgs/${ORGANIZATION}/memberships/${encodeURIComponent(context.actor)}`,
    ),
    context.actor,
  );
  await validateCurrentProtectedMain(github, context.workflowSha);
  const check = record(
    await github.request("POST", `/repos/${REPOSITORY}/check-runs`, {
      conclusion: "success",
      details_url: `${requiredEnv(env, "GITHUB_SERVER_URL")}/${REPOSITORY}/actions/runs/${requiredEnv(env, "GITHUB_RUN_ID")}`,
      head_sha: context.headSha,
      name: CHECK_NAME,
      output: {
        summary: formatTaskboxGateCheckSummary({
          baseSha: context.baseSha,
          headSha: context.headSha,
          leaseId: context.leaseId,
          planDigest: taskboxGatePlanDigest(context.plan),
          runId: context.runId,
          targetCount: context.plan.targets.length,
          workflowSha: context.workflowSha,
        }),
        title: "Taskbox AWS exact-head gate passed",
      },
      status: "completed",
    }),
    "published check run",
  );
  if (
    check.name !== CHECK_NAME ||
    check.head_sha !== context.headSha ||
    check.conclusion !== "success" ||
    record(check.app, "published check run.app").id !== CHECK_APP_ID
  ) {
    throw new Error(
      "published check run identity or GitHub Actions app integration does not match",
    );
  }
  return { checkId: requiredPositiveInteger(check.id, "published check ID"), context };
}

export function createJsonApi({
  accessClientId = "",
  accessClientSecret = "",
  baseUrl,
  token,
  fetchImpl = fetch,
}) {
  const base = new URL(requiredString(baseUrl, "Taskbox coordinator URL"));
  const hasAccess = Boolean(accessClientId);
  if (hasAccess !== Boolean(accessClientSecret)) {
    throw new Error("Taskbox Access client id and secret must be provided together");
  }
  const headers = {
    Authorization: `Bearer ${requiredString(token, "Taskbox coordinator token")}`,
    ...(hasAccess
      ? {
          "CF-Access-Client-Id": accessClientId,
          "CF-Access-Client-Secret": accessClientSecret,
        }
      : {}),
  };
  return {
    async request(requestPath, options = {}) {
      const response = await fetchImpl(new URL(requestPath, base), {
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(
          `API GET ${requestPath} failed (${response.status}): ${(await response.text()).slice(0, 300)}`,
        );
      }
      return options.text ? response.text() : response.json();
    },
  };
}

export function createGitHubApi({ token, fetchImpl = fetch }) {
  return {
    async request(method, requestPath, body) {
      const response = await fetchImpl(`https://api.github.com${requestPath}`, {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        method,
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(
          `GitHub API ${method} ${requestPath} failed (${response.status}): ${(await response.text()).slice(0, 300)}`,
        );
      }
      return response.status === 204 ? null : response.json();
    },
  };
}

async function main(phase) {
  const event = JSON.parse(readFileSync(requiredEnv(process.env, "GITHUB_EVENT_PATH"), "utf8"));
  const brokerUrl = requiredEnv(process.env, "TASKBOX_COORDINATOR");
  const broker = createJsonApi({
    accessClientId: process.env.TASKBOX_ACCESS_CLIENT_ID,
    accessClientSecret: process.env.TASKBOX_ACCESS_CLIENT_SECRET,
    baseUrl: brokerUrl.endsWith("/") ? brokerUrl : `${brokerUrl}/`,
    token: requiredEnv(process.env, "TASKBOX_COORDINATOR_TOKEN"),
  });
  const github = createGitHubApi({ token: requiredEnv(process.env, "GH_TOKEN") });
  const organization = createGitHubApi({
    token: requiredEnv(process.env, "GH_APP_TOKEN"),
  });
  const result = await runPublisher({
    phase,
    broker,
    env: process.env,
    event,
    github,
    organization,
  });
  if (phase === "proof") {
    return;
  }
  console.log(`published_check_id=${result.checkId}`);
  console.log(`published_head_sha=${result.context.headSha}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    if (process.argv[2] === "--print-command") {
      const plan = validateTaskboxGatePlan(
        JSON.parse(readFileSync(requiredString(process.argv[3], "plan path"), "utf8")),
      );
      const bootstrapSha256 = requiredString(process.argv[4], "bootstrap SHA-256");
      console.log(buildTaskboxGateCommand(plan, bootstrapSha256));
    } else if (process.argv.length === 3 && ["--proof", "--publish"].includes(process.argv[2])) {
      await main(process.argv[2].slice(2));
    } else {
      throw new Error("Taskbox gate publisher requires --proof or --publish");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
