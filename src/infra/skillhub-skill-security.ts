import { asFiniteNumber } from "@aurotrone/normalization-core/number-coercion";
import { asOptionalRecord as readObject } from "@aurotrone/normalization-core/record-coerce";
import { normalizeOptionalString } from "@aurotrone/normalization-core/string-coerce";
import pLimit from "p-limit";
import {
  fetchSkillHubSkillSecurityVerdicts,
  fetchSkillHubSkillVerification,
  type SkillHubSkillSecurityVerdictItem,
  type SkillHubSkillVerificationResponse,
} from "./skillhub-skills.js";

const MAX_SECURITY_VERDICT_BATCH_SIZE = 100;
const OWNER_QUALIFIED_FALLBACK_CONCURRENCY = 6;
const NON_SECURITY_VERIFY_REASONS = new Set(["card.missing", "card_missing"]);

type SkillHubExactSkillSecurityTarget = Parameters<
  typeof fetchSkillHubSkillSecurityVerdicts
>[0]["items"][number];

type FetchExactSkillSecurityParams = {
  items: SkillHubExactSkillSecurityTarget[];
  baseUrl?: string;
  token?: string;
  skipAuth?: boolean;
  timeoutMs?: number;
};

function normalizeOwnerHandle(ownerHandle: string | null | undefined): string | undefined {
  const normalized = normalizeOptionalString(ownerHandle)?.replace(/^@+/, "").toLowerCase();
  return normalized || undefined;
}

function normalizeTarget(target: SkillHubExactSkillSecurityTarget): SkillHubExactSkillSecurityTarget {
  const slug = target.slug.trim();
  const ownerHandle = normalizeOwnerHandle(target.ownerHandle);
  const version = target.version.trim();
  return { slug, ...(ownerHandle ? { ownerHandle } : {}), version };
}

function normalizeSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

function targetKey(target: SkillHubExactSkillSecurityTarget): string {
  return `${target.ownerHandle ?? ""}\0${normalizeSlug(target.slug)}\0${target.version}`;
}

function legacyTargetKey(
  target: Pick<SkillHubExactSkillSecurityTarget, "slug" | "version">,
): string {
  return `${normalizeSlug(target.slug)}\0${target.version}`;
}

function partitionCompatibleBatches(
  targets: SkillHubExactSkillSecurityTarget[],
): SkillHubExactSkillSecurityTarget[][] {
  const batches: Array<{
    items: SkillHubExactSkillSecurityTarget[];
    legacyKeys: Set<string>;
  }> = [];
  for (const target of targets) {
    const legacyKey = legacyTargetKey(target);
    let batch = batches.find(
      (candidate) =>
        candidate.items.length < MAX_SECURITY_VERDICT_BATCH_SIZE &&
        !candidate.legacyKeys.has(legacyKey),
    );
    if (!batch) {
      batch = { items: [], legacyKeys: new Set() };
      batches.push(batch);
    }
    batch.items.push(target);
    batch.legacyKeys.add(legacyKey);
  }
  return batches.map((batch) => batch.items);
}

function normalizeReason(reason: string | null | undefined): string {
  return normalizeOptionalString(reason)?.toLowerCase() ?? "";
}

function hasOnlyNonSecurityVerifyReasons(reasons: readonly string[]): boolean {
  return (
    reasons.length > 0 &&
    reasons.every((reason) => NON_SECURITY_VERIFY_REASONS.has(normalizeReason(reason)))
  );
}

function mapVerificationSecurity(
  verification: SkillHubSkillVerificationResponse,
  allowCleanCardOnlyPass: boolean,
): unknown {
  const security = readObject(verification.security);
  if (!security || Object.hasOwn(security, "passed")) {
    return verification.security;
  }
  const status =
    normalizeOptionalString(security.status) ?? normalizeOptionalString(security.rawStatus);
  const decisionPass = verification.ok && normalizeReason(verification.decision) === "pass";
  if (!status || (!decisionPass && !allowCleanCardOnlyPass)) {
    return verification.security;
  }
  return { ...security, passed: true };
}

function identityFailure(
  target: SkillHubExactSkillSecurityTarget,
  message: string,
): SkillHubSkillSecurityVerdictItem {
  return {
    ok: false,
    decision: "fail",
    reasons: ["security.identity_mismatch"],
    requestedSlug: target.slug,
    ...(target.ownerHandle ? { requestedOwnerHandle: target.ownerHandle } : {}),
    requestedVersion: target.version,
    slug: null,
    version: null,
    publisherHandle: null,
    security: null,
    error: { code: "identity_mismatch", message },
  };
}

function validateVerdictIdentity(
  target: SkillHubExactSkillSecurityTarget,
  item: SkillHubSkillSecurityVerdictItem,
): SkillHubSkillSecurityVerdictItem {
  const requestedSlug = normalizeOptionalString(item.requestedSlug)?.toLowerCase();
  if (requestedSlug !== normalizeSlug(target.slug)) {
    return identityFailure(
      target,
      `SkillHub returned requested slug ${requestedSlug ?? "unknown"}.`,
    );
  }
  if (normalizeOptionalString(item.requestedVersion) !== target.version) {
    return identityFailure(target, "SkillHub returned a different requested version.");
  }
  const requestedOwnerHandle = normalizeOwnerHandle(item.requestedOwnerHandle);
  if (requestedOwnerHandle && requestedOwnerHandle !== target.ownerHandle) {
    return identityFailure(target, `SkillHub returned requested owner ${requestedOwnerHandle}.`);
  }
  const resolvedSlug = normalizeOptionalString(item.slug)?.toLowerCase();
  if (resolvedSlug && resolvedSlug !== normalizeSlug(target.slug)) {
    return identityFailure(target, `SkillHub resolved skill ${resolvedSlug}.`);
  }
  const resolvedVersion = normalizeOptionalString(item.version);
  if (resolvedVersion && resolvedVersion !== target.version) {
    return identityFailure(target, `SkillHub resolved version ${resolvedVersion}.`);
  }
  if (item.ok && resolvedVersion !== target.version) {
    return identityFailure(target, "SkillHub did not return the exact requested version.");
  }
  const publisherHandle = normalizeOwnerHandle(item.publisherHandle);
  if (target.ownerHandle && item.version !== null && publisherHandle !== target.ownerHandle) {
    return identityFailure(target, `SkillHub resolved publisher ${publisherHandle ?? "unknown"}.`);
  }
  return item;
}

function correlateBatchItems(
  targets: SkillHubExactSkillSecurityTarget[],
  items: SkillHubSkillSecurityVerdictItem[],
): Map<string, SkillHubSkillSecurityVerdictItem> {
  if (items.length !== targets.length) {
    throw new Error(
      `SkillHub skill security verdict request returned ${items.length} verdicts for ${targets.length} targets.`,
    );
  }
  const byKey = new Map(targets.map((target) => [targetKey(target), target]));
  const byLegacyKey = new Map(targets.map((target) => [legacyTargetKey(target), target]));
  const correlated = new Map<string, SkillHubSkillSecurityVerdictItem>();
  for (const item of items) {
    const requestedSlug = normalizeOptionalString(item.requestedSlug)?.toLowerCase();
    const requestedVersion = normalizeOptionalString(item.requestedVersion);
    const requestedOwnerHandle = normalizeOwnerHandle(item.requestedOwnerHandle);
    if (!requestedSlug || !requestedVersion) {
      throw new Error("SkillHub skill security verdict response omitted request identity.");
    }
    const target = requestedOwnerHandle
      ? byKey.get(
          targetKey({
            slug: requestedSlug,
            ownerHandle: requestedOwnerHandle,
            version: requestedVersion,
          }),
        )
      : byLegacyKey.get(legacyTargetKey({ slug: requestedSlug, version: requestedVersion }));
    if (!target || correlated.has(targetKey(target))) {
      throw new Error("SkillHub skill security verdict response could not be correlated safely.");
    }
    correlated.set(targetKey(target), item);
  }
  return correlated;
}

export async function fetchExactSkillHubSkillSecurityVerdicts(
  params: FetchExactSkillSecurityParams,
): Promise<SkillHubSkillSecurityVerdictItem[]> {
  const targets = params.items.map(normalizeTarget);
  const fetchOptions = {
    baseUrl: params.baseUrl,
    token: params.token,
    ...(params.skipAuth !== undefined ? { skipAuth: params.skipAuth } : {}),
    timeoutMs: params.timeoutMs,
  };
  const keys = new Set<string>();
  for (const target of targets) {
    const key = targetKey(target);
    if (keys.has(key)) {
      throw new Error("SkillHub skill security verdict request contains duplicate targets.");
    }
    keys.add(key);
  }

  const resolved = new Map<string, SkillHubSkillSecurityVerdictItem>();
  for (const batch of partitionCompatibleBatches(targets)) {
    const response = await fetchSkillHubSkillSecurityVerdicts({
      ...fetchOptions,
      items: batch,
    });
    const correlated = correlateBatchItems(batch, response.items);
    const fallbackLimit = pLimit(OWNER_QUALIFIED_FALLBACK_CONCURRENCY);
    const resolvedBatch = await Promise.all(
      batch.map(async (target) => {
        const key = targetKey(target);
        const item = correlated.get(key);
        if (!item) {
          throw new Error("SkillHub skill security verdict response omitted a target.");
        }
        const ownerHandle = target.ownerHandle;
        const fallbackItem =
          ownerHandle && item.error?.code === "skill_not_found"
            ? await fallbackLimit(async () => {
                const verification = await fetchSkillHubSkillVerification({
                  ...fetchOptions,
                  slug: target.slug,
                  ownerHandle,
                  version: target.version,
                });
                const skill = readObject(verification.skill);
                const publisher = readObject(verification.publisher);
                const versionRecord = readObject(verification.version);
                const security = readObject(verification.security);
                const pageUrl = normalizeOptionalString(verification.pageUrl);
                const reasons = verification.reasons
                  .map((reason) => normalizeOptionalString(reason))
                  .filter((reason): reason is string => Boolean(reason));
                const securityStatus = normalizeReason(
                  normalizeOptionalString(security?.status) ??
                    normalizeOptionalString(security?.rawStatus),
                );
                const cardOnlyCleanFailure =
                  !verification.ok &&
                  securityStatus === "clean" &&
                  hasOnlyNonSecurityVerifyReasons(reasons);
                const verifiedVersion =
                  normalizeOptionalString(verification.version) ??
                  normalizeOptionalString(versionRecord?.version);
                return {
                  ok: cardOnlyCleanFailure ? true : verification.ok,
                  decision: cardOnlyCleanFailure ? "pass" : verification.decision,
                  reasons: cardOnlyCleanFailure ? [] : reasons,
                  requestedSlug: target.slug,
                  requestedOwnerHandle: ownerHandle,
                  requestedVersion: target.version,
                  slug:
                    normalizeOptionalString(verification.slug) ??
                    normalizeOptionalString(skill?.slug),
                  version: verifiedVersion ?? (cardOnlyCleanFailure ? target.version : null),
                  displayName:
                    normalizeOptionalString(verification.displayName) ??
                    normalizeOptionalString(skill?.displayName),
                  publisherHandle:
                    normalizeOptionalString(verification.publisherHandle) ??
                    normalizeOptionalString(publisher?.handle),
                  publisherDisplayName:
                    normalizeOptionalString(verification.publisherDisplayName) ??
                    normalizeOptionalString(publisher?.displayName),
                  createdAt:
                    verification.createdAt ?? asFiniteNumber(versionRecord?.createdAt) ?? null,
                  checkedAt: asFiniteNumber(security?.checkedAt) ?? null,
                  ...(pageUrl ? { skillUrl: pageUrl } : {}),
                  ...(pageUrl
                    ? {
                        securityAuditUrl: `${pageUrl}/security-audit?version=${encodeURIComponent(target.version)}`,
                      }
                    : {}),
                  security: mapVerificationSecurity(verification, cardOnlyCleanFailure),
                };
              })
            : item;
        return [key, validateVerdictIdentity(target, fallbackItem)] as const;
      }),
    );
    for (const [key, item] of resolvedBatch) {
      resolved.set(key, item);
    }
  }
  return targets.map((target) => {
    const item = resolved.get(targetKey(target));
    if (!item) {
      throw new Error("SkillHub skill security verdict resolution omitted a target.");
    }
    return item;
  });
}
