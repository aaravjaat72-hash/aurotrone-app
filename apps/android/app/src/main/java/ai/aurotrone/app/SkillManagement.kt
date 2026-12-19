package ai.aurotrone.app

import ai.aurotrone.app.gateway.ErrorShape
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject

internal const val SKILLHUB_INSTALL_REQUEST_TIMEOUT_MS = 125_000L
internal const val SKILLHUB_SKILL_GATEWAY_UNAVAILABLE = "Update the Gateway to search and install SkillHub skills from Android."
internal val SKILLHUB_SKILL_GATEWAY_METHODS = setOf("skills.search", "skills.detail", "skills.install")
internal const val SKILLHUB_UNSCANNED_TRUST_STATE = "not-scanned-by-skillhub"

data class GatewaySkillSummary(
  val skillKey: String,
  val name: String,
  val description: String?,
  val source: String,
  val emoji: String?,
  val disabled: Boolean,
  val eligible: Boolean,
  val blockedByAllowlist: Boolean,
  val blockedByAgentFilter: Boolean,
  val bundled: Boolean,
  val missingCount: Int,
  val installCount: Int,
  val auroHubSlug: String? = null,
  val auroHubValid: Boolean = false,
  /** Exact reference this skill was installed from; an install-only source keeps its identity. */
  val auroHubRequestedReference: String? = null,
  val auroHubOwnerHandle: String? = null,
  val auroHubInstalledVersion: String? = null,
)

internal fun parseSkillSummaries(skills: JsonArray?): List<GatewaySkillSummary> =
  skills
    .mapObjects { obj ->
      val name = obj.nonBlankString("name") ?: return@mapObjects null
      val missing = obj["missing"] as? JsonObject
      val auroHub = obj["skillhub"] as? JsonObject
      GatewaySkillSummary(
        skillKey = obj.nonBlankString("skillKey") ?: name,
        name = name,
        description = obj.nonBlankString("description"),
        source = obj.nonBlankString("source") ?: "unknown",
        emoji = obj.nonBlankString("emoji"),
        disabled = obj.boolean("disabled"),
        eligible = obj.boolean("eligible"),
        blockedByAllowlist = obj.boolean("blockedByAllowlist"),
        blockedByAgentFilter = obj.boolean("blockedByAgentFilter"),
        bundled = obj.boolean("bundled"),
        missingCount = skillMissingCount(missing),
        installCount = (obj["install"] as? JsonArray)?.size ?: 0,
        auroHubSlug =
          auroHub.nonBlankString("slug"),
        auroHubValid = auroHub.boolean("valid"),
        auroHubRequestedReference =
          auroHub.nonBlankString("requestedReference"),
        auroHubOwnerHandle =
          auroHub.nonBlankString("ownerHandle"),
        auroHubInstalledVersion =
          auroHub.nonBlankString("installedVersion"),
      )
    }

private fun skillMissingCount(missing: JsonObject?): Int = listOf("bins", "env", "config", "os").sumOf { key -> (missing?.get(key) as? JsonArray)?.size ?: 0 }

data class GatewaySkillHubSkillSearchState(
  val query: String = "",
  val searching: Boolean = false,
  val results: List<GatewaySkillHubSkillSummary> = emptyList(),
  val reviewingSlug: String? = null,
  val installReview: GatewaySkillHubInstallReview? = null,
  val installingSlugs: Set<String> = emptySet(),
  val errorText: String? = null,
  val messageText: String? = null,
)

data class GatewaySkillHubSkillSummary(
  val slug: String,
  val installRef: String?,
  val installOnly: Boolean?,
  val trustState: String?,
  val displayName: String,
  val summary: String?,
  val version: String?,
) {
  /**
   * Several publishers can share one slug, so the Gateway-supplied reference is what identifies a
   * result, what distinguishes rows, and what install must send back. It names the result's own
   * source, so it is never rebuilt from owner and slug.
   */
  val reference: String
    get() = installRef?.trim()?.takeIf(String::isNotEmpty) ?: slug

  /**
   * Drives the affordance, so no client has to recognize external reference spellings itself.
   * Only an explicit install-only result skips review: a Gateway that predates this field omits
   * it, and those results must keep the reviewed-version flow they have always used.
   */
  val canReadDetails: Boolean
    get() = installOnly != true

  val isUnscannedSource: Boolean
    get() = trustState == SKILLHUB_UNSCANNED_TRUST_STATE
}

data class GatewaySkillHubInstallReview(
  val slug: String,
  val displayName: String,
  val summary: String?,
  val version: String,
  val author: String,
)

internal data class GatewaySkillHubInstallRejection(
  val message: String,
  val warning: String?,
)

internal fun parseSkillHubSearchResults(
  raw: String,
  json: Json,
): List<GatewaySkillHubSkillSummary> {
  val root = json.parseToJsonElement(raw) as? JsonObject ?: return emptyList()
  return (root["results"] as? JsonArray)
    .mapObjects { value ->
      val slug = value.nonBlankString("slug") ?: return@mapObjects null
      val displayName = value.nonBlankString("displayName") ?: return@mapObjects null
      GatewaySkillHubSkillSummary(
        slug = slug,
        installRef = value.nonBlankString("installRef"),
        installOnly = (value["installOnly"] as? JsonPrimitive)?.booleanOrNull,
        trustState = value.nonBlankString("trustState"),
        displayName = displayName,
        summary = value.nonBlankString("summary"),
        version = value.nonBlankString("version"),
      )
    }
}

internal fun parseSkillHubInstallReview(
  raw: String,
  fallback: GatewaySkillHubSkillSummary,
  json: Json,
): GatewaySkillHubInstallReview? {
  val root = json.parseToJsonElement(raw) as? JsonObject ?: return null
  val skill = root["skill"] as? JsonObject
  val latestVersion = root["latestVersion"] as? JsonObject
  val owner = root["owner"] as? JsonObject
  // The detail response is the install review boundary. Prefer its current
  // version over the potentially stale search result shown before review.
  val version = latestVersion?.nonBlankString("version") ?: fallback.version ?: return null
  val ownerDisplayName = owner?.nonBlankString("displayName")
  val ownerHandle = owner?.nonBlankString("handle")
  val reviewedSlug =
    canonicalSkillHubSkillReference(
      slug = skill?.nonBlankString("slug") ?: fallback.slug,
      ownerHandle = ownerHandle,
    ) ?: return null
  val author =
    when {
      ownerDisplayName != null && ownerHandle != null && !ownerDisplayName.equals(ownerHandle, ignoreCase = true) -> "$ownerDisplayName (@$ownerHandle)"
      ownerDisplayName != null -> ownerDisplayName
      ownerHandle != null -> "@$ownerHandle"
      else -> "Unknown publisher"
    }
  return GatewaySkillHubInstallReview(
    slug = reviewedSlug,
    displayName = skill?.nonBlankString("displayName") ?: fallback.displayName,
    summary = skill?.nonBlankString("summary") ?: fallback.summary,
    version = version,
    author = author,
  )
}

internal fun auroHubInstallRejection(error: ErrorShape): GatewaySkillHubInstallRejection =
  GatewaySkillHubInstallRejection(
    message = error.message.ifBlank { "The Gateway rejected this SkillHub install." },
    warning =
      error.details
        ?.skillhubWarning
        ?.trim()
        ?.takeIf(String::isNotEmpty),
  )

internal fun supportsSkillHubSkillManagement(methods: Set<String>): Boolean = methods.containsAll(SKILLHUB_SKILL_GATEWAY_METHODS)

internal fun auroHubSearchParams(query: String): String =
  buildJsonObject {
    query.trim().takeIf(String::isNotEmpty)?.let { put("query", JsonPrimitive(it)) }
    put("limit", JsonPrimitive(25))
  }.toString()

internal fun auroHubDetailParams(slug: String): String = buildJsonObject { put("slug", JsonPrimitive(slug)) }.toString()

internal fun auroHubInstallParams(
  slug: String,
  version: String?,
): String =
  buildJsonObject {
    put("source", JsonPrimitive("skillhub"))
    put("slug", JsonPrimitive(slug))
    version?.trim()?.takeIf(String::isNotEmpty)?.let { put("version", JsonPrimitive(it)) }
    put("timeoutMs", JsonPrimitive(120_000))
  }.toString()

internal fun skillEnabledParams(
  skillKey: String,
  enabled: Boolean,
): String =
  buildJsonObject {
    put("skillKey", JsonPrimitive(skillKey))
    put("enabled", JsonPrimitive(enabled))
  }.toString()

internal fun formatSkillHubInstallMessage(
  message: String,
  warning: String?,
): String = if (warning.isNullOrBlank()) message else "$message\n\n$warning"

internal fun isSkillHubSkillInstalled(
  skills: List<GatewaySkillSummary>,
  slug: String,
  version: String? = null,
): Boolean {
  val reference = parseSkillHubSkillReference(slug) ?: return false
  return skills.any { it.matchesSkillHubReference(reference) && (version == null || it.auroHubInstalledVersion == version) }
}

internal fun isSkillHubSkillInstalled(
  skills: List<GatewaySkillSummary>,
  searchResult: GatewaySkillHubSkillSummary,
): Boolean =
  if (!searchResult.canReadDetails) {
    isSkillHubSkillInstalledByReference(skills, searchResult.reference)
  } else {
    isSkillHubSkillInstalled(skills, searchResult.reference, searchResult.version)
  }

/**
 * Readback for an install-only source. Its reference is not a `@owner/slug` spelling, so the slug
 * comparison never matches it; the Gateway records the exact reference instead.
 */
internal fun isSkillHubSkillInstalledByReference(
  skills: List<GatewaySkillSummary>,
  requestedReference: String,
): Boolean {
  val reference = requestedReference.trim()
  if (reference.isEmpty()) return false
  return skills.any { it.auroHubValid && it.auroHubRequestedReference == reference }
}

internal fun isSkillHubSkillOperationActive(
  activeSlugs: Set<String>,
  slug: String,
): Boolean {
  val reference = parseSkillHubSkillReference(slug) ?: return false
  return activeSlugs.any { activeSlug ->
    val active = parseSkillHubSkillReference(activeSlug) ?: return@any false
    active.slug.equals(reference.slug, ignoreCase = true) &&
      (
        active.ownerHandle == null ||
          reference.ownerHandle == null ||
          active.ownerHandle.equals(reference.ownerHandle, ignoreCase = true)
      )
  }
}

private data class SkillHubSkillReference(
  val slug: String,
  val ownerHandle: String?,
)

private fun parseSkillHubSkillReference(rawValue: String): SkillHubSkillReference? {
  val value = rawValue.trim()
  if (value.isEmpty()) return null
  if (!value.startsWith("@")) return SkillHubSkillReference(value, null)
  val parts = value.drop(1).split("/")
  if (parts.size != 2 || parts.any(String::isEmpty)) return null
  return SkillHubSkillReference(slug = parts[1], ownerHandle = parts[0].lowercase())
}

private fun canonicalSkillHubSkillReference(
  slug: String,
  ownerHandle: String?,
): String? {
  val reference = parseSkillHubSkillReference(slug) ?: return null
  val owner = ownerHandle?.trim()?.takeIf(String::isNotEmpty)?.lowercase() ?: reference.ownerHandle
  return owner?.let { "@$it/${reference.slug}" } ?: reference.slug
}

private fun GatewaySkillSummary.matchesSkillHubReference(reference: SkillHubSkillReference): Boolean {
  if (!auroHubValid) return false
  val installedReference = auroHubSlug?.let(::parseSkillHubSkillReference) ?: return false
  if (!installedReference.slug.equals(reference.slug, ignoreCase = true)) return false
  val requestedOwner = reference.ownerHandle ?: return true
  val installedOwner = installedReference.ownerHandle ?: auroHubOwnerHandle
  return installedOwner?.equals(requestedOwner, ignoreCase = true) == true
}

internal fun auroHubInstallOutcomeUnknownMessage(slug: String): String = "The result for $slug is unknown. Reconnect, refresh Skills, then retry; the Gateway safely joins a matching install that is still running."
