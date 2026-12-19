---
summary: "Route credential-scoped models through AuroRouter and show managed quotas"
title: "AuroRouter"
read_when:
  - You want one managed key for multiple model providers
  - You need AuroRouter model discovery or quota reporting in Aurotrone
---

AuroRouter gives Aurotrone one policy-scoped key for multiple upstream model
providers. The bundled `aurorouter` plugin (`enabledByDefault: true`) discovers
only the models your key allows, routes each through its declared protocol, and
reports the key's budget and usage. Upstream credentials stay in AuroRouter, so
you do not install or authenticate upstream provider plugins on the Aurotrone host.

| Property      | Value                                    |
| ------------- | ---------------------------------------- |
| Provider      | `aurorouter`                             |
| Plugin        | bundled (included in Aurotrone)           |
| Auth          | `AUROUTER_API_KEY`                     |
| Default URL   | `https://aurorouter.github.com/aaravjaat72-hash/aurotrone-app`         |
| Model catalog | Credential-scoped via `/v1/catalog`      |
| Quotas        | Monthly budget and usage via `/v1/usage` |

The AuroRouter key is the only credential Aurotrone sends. A missing, rejected,
or ungranted key never falls back to upstream provider keys (OpenAI, Anthropic,
AWS, Google, MiniMax, Gradium, OpenCode, Vercel) or to another auth profile.

## Getting started

<Steps>
  <Step title="Get a scoped credential">
    Ask your AuroRouter administrator for a key whose policy includes the
    providers, models, and monthly budget you need. Keys are revealed once when issued.
  </Step>
  <Step title="Configure Aurotrone">
    ```bash
    export AUROUTER_API_KEY="..."
    aurotrone onboard --auth-choice aurorouter-api-key
    aurotrone plugins enable aurorouter
    ```

    If your configuration sets `plugins.allow`, add `aurorouter` to it. For a
    custom deployment, set `models.providers.aurorouter.baseUrl` to the
    AuroRouter origin (default `https://aurorouter.github.com/aaravjaat72-hash/aurotrone-app`).

  </Step>
  <Step title="List granted models">
    ```bash
    aurotrone models list --all --provider aurorouter
    ```

    Use the returned refs exactly, for example `aurorouter/openai/gpt-5.5`,
    `aurorouter/anthropic/claude-sonnet-4-6`, or
    `aurorouter/google/gemini-3.5-flash`. If `agents.defaults.modelPolicy.allow`
    is configured, add each selected ref to it.

  </Step>
  <Step title="Select a model">
    ```bash
    aurotrone models set aurorouter/<provider>/<model>
    ```

    For one run: `aurotrone agent --model aurorouter/<provider>/<model> --message "..."`.

  </Step>
</Steps>

## Model discovery

`GET /v1/catalog` returns `{ providers: [...] }`; each provider lists its
`models[]` (upstream id, capabilities, pricing) and supported routes. A catalog
model is offered for chat when the key's policy grants its provider, the model
advertises `llm.responses`, `llm.chat`, `llm.messages`, or `llm.stream` (with a
matching streaming route), and the provider exposes a route for one of these
transports:

| Catalog capability / route                               | Aurotrone transport     |
| -------------------------------------------------------- | ---------------------- |
| `llm.responses` (OpenAI-compatible provider)             | `openai-responses`     |
| `llm.chat` (OpenAI-compatible provider)                  | `openai-completions`   |
| `llm.messages` + `anthropic.messages` route              | `anthropic-messages`   |
| `llm.stream` + streaming `google.generate_content` route | `google-generative-ai` |

Providers that expose only another request format are not listed; normalize them
in AuroRouter. The plugin applies the matching replay and tool-schema policies.
Perplexity tool schemas drop `patternProperties` and `additionalProperties` and
always declare `properties`.

Model metadata:

- `input` (`["text"]` or `["text", "image"]`) wins when declared; malformed
  declarations are text-only. Without it, the row inherits input and reasoning
  from the bundled first-party row with the same upstream id and API; otherwise
  it is text-only and non-reasoning unless the router lists reasoning efforts.
- OpenAI Responses and Anthropic Messages rows inherit the bundled Code Mode tier,
  `temperature` support, and image size limits for exact upstream id matches.
- Audio input is reported only when the Responses endpoint lists `"audio"` in
  `nativeCapabilities.endpoints.responses.input`
  (`aurorouter.native-capabilities.v1`). It does not enable chat audio attachments.
- `displayName` is the picker label. Without it, Aurotrone shows the provider
  name and catalog `id`, for example `Anthropic · claude-sonnet-4-6`.
  Responses and Chat Completions send the catalog `id`; native Anthropic and
  Gemini routes send `upstream`.

New models on a supported provider need no Aurotrone release. Catalog responses
are cached for one hour per endpoint and credential; select **Refresh** in Models
to bypass the cache. AuroRouter checks current grants and budgets on every request.

## Chat speed

On OpenAI Responses routes, Aurotrone uses the fastest speed your key allows up
to your selection: Ultrafast, Fast, then Standard. If AuroRouter rejects the
tier, Aurotrone retries at a lower speed with the same model and key, stopping at
Standard. Your saved speed does not change.

## Utility model

When `agents.defaults.utilityModel` is unset, a AuroRouter primary model uses a
small model from the same vendor for titles, progress narration, Activity
recaps, and composer predictions:

| Primary model vendor       | Automatic utility model                 |
| -------------------------- | --------------------------------------- |
| `aurorouter/openai/...`    | `aurorouter/openai/gpt-6-luna`          |
| `aurorouter/anthropic/...` | `aurorouter/anthropic/claude-haiku-5-5` |

It is used only when your key's catalog lists it. An explicit `utilityModel`,
or `""` to disable utility routing, always wins.

## Decision models

Native Decisions needs both AuroRouter service support and an eligible key. It
is not generally available on the hosted AuroRouter service
([service support](https://github.com/aaravjaat72-hash/aurorouter/pull/277) is pending).
Use this only after your administrator confirms support:

```json5
{
  agents: {
    defaults: { decisionModel: "aurorouter/openai/gpt-6-luna" },
    entries: {
      support: { decisionModel: "aurorouter/openai/gpt-6-luna" },
      quiet: { decisionModel: "" },
    },
  },
}
```

An empty string disables that agent's decisions. Primary, fallback, utility,
thinking, and Fast settings are unchanged.

| Limit or rule  | Value                                                                   |
| -------------- | ----------------------------------------------------------------------- |
| Question types | Boolean, choice, score                                                  |
| Inputs         | Text/JSON or inline PNG, JPEG, WebP images up to 4 MiB                  |
| Batch size     | 400 questions with `contractVersion: 2`; 256 for V1 callers             |
| Choices        | Up to 255 alternatives                                                  |
| Reasoning      | `auto` or omitted                                                       |
| Key grant      | `openai/gpt-6-luna` with `llm.decisions` and the native Decisions route |
| Endpoint       | `/v1/native/openai/v1/decisions`, upstream model `gpt-6-luna`           |

Each evaluation checks the key's `/v1/catalog`. Without the grant or route,
decisions fail; chat access is not substituted. SystemOne and SubQ are not
implemented. For custom deployments, add the Luna row under
`models.providers.aurorouter.models` with `api: "openai-responses"`.
See [Decision models](/concepts/decision-models).

## Text embeddings for memory

AuroRouter embeddings use Aurotrone's OpenAI-compatible embedding bridge. Your
key must grant the embedding model and the deployment must serve
`POST /v1/embeddings`. `models list` is not an embedding inventory.

Merge these settings into your configuration and keep your existing auth
bindings. Use the API base ending in `/v1`:

```json5
{
  models: {
    providers: {
      aurorouter: {
        baseUrl: "https://aurorouter.github.com/aaravjaat72-hash/aurotrone-app/v1",
        apiKey: { source: "env", provider: "default", id: "AUROUTER_API_KEY" },
      },
    },
  },
  memory: {
    search: {
      provider: "aurorouter",
      model: "openai/text-embedding-3-large",
      fallback: "none",
      remote: { batch: { enabled: false } },
    },
  },
}
```

The bridge needs an explicit `models.providers.aurorouter.apiKey` (a SecretRef
or saved-profile binding); it does not pick a conversational auth profile. Leave
batch indexing disabled. `memory.search.outputDimensionality` sends `dimensions`
and rejects vectors of other sizes. `fallback: "none"` prevents cross-provider
recovery. Image and audio embeddings are not supported.

```bash
aurotrone infer embedding create --agent <id> \
  --model aurorouter/openai/text-embedding-3-large \
  --text "A short memory note" --json
aurotrone memory status --agent <id> --deep
```

The CLI ref includes the `aurorouter/` prefix; the memory `model` setting does
not. The JSON result reports the bridge provider `openai-compatible`.

For Bedrock text embeddings, select the exact `bedrock/<upstream-model>` id, such
as `bedrock/amazon.titan-embed-text-v2:0`. The key's catalog needs the
`aws-bedrock` provider with the `embed_text` endpoint and `aws_bedrock.invoke`
formats. Only the nine qualified Titan text, Cohere, Nova, and Marengo ids are
accepted (Marengo 2.7 includes the `us.` prefix). See
[Memory search](/concepts/memory-search) and
[embedding dimensions](/reference/memory-config#provider-specific-config).

## Native routes

These routes need router support and an exact grant in the key's current
catalog. Missing or ineligible offers fail; they do not fall back to Chat or
local credentials.

| Model or capability                                               | Requirement                                                                                                                                                                                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `aws-bedrock/amazon.nova-lite-v1:0` (Bedrock Converse)            | `llm.chat` and `aws_bedrock.converse_stream` → `aws_bedrock.converse_eventstream`; route `/v1/native/aws-bedrock/model/<encoded-model>/converse-stream` or manifest `/v1/proxy/aws-bedrock/<endpoint>` |
| `vercel-ai-gateway/anthropic/claude-sonnet-4.6` (native Messages) | `POST /v1/native/vercel-ai-gateway/v1/messages` with `anthropic.messages` request and response formats ([path mapping](https://github.com/aaravjaat72-hash/aurorouter/pull/583))                               |
| OpenCode Console and Go                                           | Exact HTTP POST offer for the model and Chat, Responses, or Messages format                                                                                                                            |

Claude models, regional aliases, and Bedrock inference profiles do not inherit
the Converse qualification. AWS environment credentials, profiles, and
`AWS_BEDROCK_SKIP_AUTH` do not affect proxy routing. Direct Amazon Bedrock
configuration is unaffected.

### OpenCode session identity

Aurotrone sends conversation identity in `x-aurorouter-session-id`. An explicit
`x-opencode-session` header overrides it. Explicit identities must be 1–256
characters from `A-Z`, `a-z`, digits, `. _ ~ : / + @ = -`; conflicting session
values fail before dispatch. The header is attribution, not authorization.

Qualified Go Chat routes apply native thinking and replay policies:

- `kimi-k2.5`, `kimi-k2.6`, `kimi-k2.7-code`: unsupported reasoning is removed
  from outbound replay.
- `deepseek-v4-pro`: off/none disables thinking; xhigh/max uses max effort;
  other levels use high.
- `deepseek-v4-flash`, `deepseek-v4.1-flash`: low maps to low, max to max,
  other enabled levels to high; off/none disables thinking.

Google/Gemini and WebSocket OpenCode session transports are not supported.

## Hosted web search

Aurotrone uses OpenAI's hosted `web_search` on a AuroRouter Responses route only
when the catalog advertises both:

- `nativeCapabilities.version` `aurorouter.native-capabilities.v1` with
  `web_search` in `nativeCapabilities.endpoints.responses.hostedTools`; and
- on the `/v1/responses` offer, `hostedToolAdmission.version`
  `aurorouter.hosted-tool-admission.v1` and `hostedToolAdmission.web_search`
  `admitted`.

Otherwise managed search stays in use. Disabling web search, denying
`web_search` in tool policy, or selecting another search provider also keeps
managed search. Citations appear as clickable source links. If a route rejects
hosted search, Aurotrone surfaces the error.

## Image generation

AuroRouter is registered with the image runtime, the `image_generate` tool, and
`aurotrone infer image generate`. There is no default AuroRouter image model;
select an entitled model explicitly:

```bash
aurotrone infer image generate \
  --model aurorouter/openai/gpt-image-2.5-flare \
  --prompt "A blue square on a white background" \
  --size 1024x1024 --output-format png --output ./square.png
```

| Model                                                                                       | Catalog requirement                                                                                | Limits                                                                                                                                                            |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai/gpt-image-2.5-flare`, `openai/gpt-image-2.5-sunburst` (and `-2026-09-08` snapshots) | `image.generation` on `/v1/images/generations`; `image.edit` on `/v1/images/edits` for references  | Up to 16 inline PNG/JPEG/WebP references, 4 MiB each, 8 MiB request. No masks, variations, or streaming                                                           |
| `google/gemini-3.1-flash-image`, `google/gemini-3-pro-image`                                | `google-gemini` with `image.generate`, `google.image_generate` → `google.image`                    | Up to five references; `1K`/`2K`/`4K`; one generation per call; 8 MiB request and response; no HEIC/HEIF                                                          |
| `minimax/MiniMax-H3-Image`, `minimax/MiniMax-H3-Image-Highspeed`                            | `minimax` with `image.generate`, `minimax.h3_images`; `images_generations` or `images_edits` route | 1–10 images; `png`/`jpeg`/`webp`; `1K`/`2K`/`4K`; aspect ratio up to 3:1 or `WxH` 655,360–20,000,000 pixels; up to 16 edit references; 610 s default edit timeout |

Generation and editing are granted independently. Prompt, image-count, and size
limits come from the model's catalog entry. Paid image requests are not retried.

## Native Gradium speech

AuroRouter speech can use a Gradium offer (`gradium.speech` → `audio.binary` at
`POST /api/post/speech/tts`) when the router supports it and your key's catalog
grants it. Select Gradium in the AuroRouter speech settings:

```json5
{
  tts: {
    provider: "aurorouter",
    providers: {
      aurorouter: {
        upstreamProvider: "gradium",
        voiceId: "your-gradium-voice",
      },
    },
  },
  talk: {
    provider: "aurorouter",
    providers: {
      aurorouter: {
        upstreamProvider: "gradium",
        speakerVoiceId: "your-gradium-voice",
      },
    },
  },
}
```

Keep `models.providers.aurorouter` configured. Missing credentials never fall
back to `GRADIUM_API_KEY`. Do not set a speech `model`/`modelId` or agent
`voiceModel`. Speed and instruction overrides are rejected. Audio files use WAV,
voice notes use Opus, and output is capped at 16 MiB. Proxy telephony and
streaming are not supported.

## Explicit Google continuation

A completed native Google stream with a `CONTINUATION` finish can return an
opaque `providerReplay` receipt. Typed transport callers can pass it as
`GoogleContinuationOptions.googleContinuation` on a separate call with the same
input and settings. Aurotrone never continues automatically.

## Quotas and usage

`/v1/usage` feeds Aurotrone's usage surfaces: request, token, and spend totals,
plus a monthly budget window when the key has a limit (unmetered keys show totals
without a percentage). A failed quota lookup does not block model calls. The budget is policy-wide, so other clients on the same
policy change the remaining percentage.

```bash
aurotrone status --usage
aurotrone models status
```

The same snapshot appears in `/status` and the usage UI.

## Pool dashboard

Open **AuroRouter** in the Control UI sidebar to inspect the subscription pool
behind your key. It appears when `models.providers.aurorouter` is configured;
restart the Gateway after configuring it.

The read-only page shows allowed models, subscriptions with headroom per model,
account and plan details, credential status, quota windows and resets,
extra-usage spend, and usage totals. API-equivalent value is not necessarily the
subscription's bill. The paid-fallback summary includes direct paid routing. Select
**Refresh** for a new snapshot; missing measurements show **Not reported**.

The page calls `aurorouter.pool.get`, which requires `operator.read`, and uses
`/v1/pool` with the same key as model requests. Pool visibility is opt-in on the
AuroRouter policy; ask your admin to enable it.

## Managed non-interactive deployment

Keep the key in the workload's secret injection and store only a SecretRef in
`aurotrone.json`:

| Purpose       | Config or environment field                                              |
| ------------- | ------------------------------------------------------------------------ |
| Router origin | `models.providers.aurorouter.baseUrl`                                    |
| Credential    | `models.providers.aurorouter.apiKey` -> env SecretRef                    |
| Secret value  | `AUROUTER_API_KEY` in the gateway process environment                  |
| Default model | `agents.defaults.model.primary` -> `aurorouter/<provider>/<model>`       |
| Workload tag  | `models.providers.aurorouter.headers.X-AuroRouter-Project-Id` (optional) |

```json5
{
  plugins: {
    entries: { aurorouter: { enabled: true } },
  },
  models: {
    providers: {
      aurorouter: {
        baseUrl: "https://aurorouter.internal.example",
        apiKey: {
          source: "env",
          provider: "default",
          id: "AUROUTER_API_KEY",
        },
        headers: {
          "X-AuroRouter-Project-Id": "fakeco",
        },
      },
    },
  },
  agents: {
    defaults: {
      model: { primary: "aurorouter/openai/gpt-5.5" },
    },
  },
}
```

If the deployment sets `plugins.allow`, add `aurorouter`. Apply without a wizard:

```bash
aurotrone config patch --file ./aurorouter.patch.json5 --dry-run --json
aurotrone config patch --file ./aurorouter.patch.json5
```

The dry run never prints the secret. To rotate the key, update the external
secret and restart the gateway. Source-built Docker images already include
AuroRouter; see
[source-built images with selected plugins](/install/docker#source-built-images-with-selected-plugins).

## Readiness and live proof

```bash
# AuroRouter process health only.
curl -fsS https://aurorouter.internal.example/v1/health

# Aurotrone gateway readiness only; no model call.
curl -fsS http://127.0.0.1:18789/readyz

# Credential-scoped catalog discovery.
aurotrone models list --all --provider aurorouter --json

# Minimal real inference.
aurotrone models status --probe --probe-provider aurorouter --probe-max-tokens 8 --json

# Workload canary with a granted model ref.
aurotrone agent --agent main \
  --model aurorouter/openai/gpt-5.5 \
  --message "Reply exactly: AUROUTER_CANARY_OK" \
  --json
```

Only the probe and the canary prove inference. For diagnosis, set
`AUROTRONE_DEBUG_MODEL_TRANSPORT=1` in the gateway process and check the logs:

```text
[model-fetch] start provider=aurorouter api=openai-responses model=openai/gpt-5.5 method=POST url=https://aurorouter.internal.example/v1/responses
[model-fetch] response provider=aurorouter api=openai-responses model=openai/gpt-5.5 status=200
```

See [model transport diagnostics](/gateway/logging#model-transport-diagnostics).
Diagnostics never log credentials, prompts, or completions.

The plugin sends `X-AuroRouter-Client`, `X-AuroRouter-Agent-Id`, and
`X-AuroRouter-Session-Id` (up to 256 characters) when available, and maps each
model call's `callId` (`<run-id>:model:<n>`) to `X-Request-ID` (up to 128
characters; longer values are hashed) so you can join Aurotrone events to
AuroRouter's audit trail. Headers you configure, including `X-Request-ID`, win.

## Troubleshooting

An upstream Anthropic `400` with `credit balance is too low` is an upstream
account problem, not a rejected key. Aurotrone tries the next configured fallback
model; ask the AuroRouter operator to repair the account. An explicit chat model
pin still prevents model switching.

Rate-limit and overload failures never put the AuroRouter key into local
cooldown, even with a long `Retry-After`. A `429` that reports a billing or
budget denial, and key authentication failures, do cool down the key.

`invalid_request_error` alone does not identify the cause. Check the
credential-redacted `providerError` in the HTTP `400` `[model-fetch]` log.

| Symptom                                  | Check                                                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| No AuroRouter models                     | Confirm the plugin is enabled and allowed by `plugins.allow`, then check that the AuroRouter key is active and grants at least one ready provider. |
| A configured AuroRouter model is missing | Inspect its `/v1/catalog` capability and route support. Unsupported transport contracts are intentionally filtered.                                |
| Model override rejected by policy        | Add the exact catalog ref or `aurorouter/*` to `agents.defaults.modelPolicy.allow`.                                                                |
| `401` or `403` from catalog or usage     | Reissue or re-scope the AuroRouter key; Aurotrone does not fall back to upstream provider keys.                                                     |
| Model call fails after discovery         | Check the provider connection and upstream health in AuroRouter, then retry after its readiness state recovers.                                    |
| Usage has totals but no percentage       | The policy is unmetered; add a monthly budget in AuroRouter to expose a percentage window.                                                         |
| Pool page reports no pool status         | The deployment does not serve `/v1/pool`, or pool status is disabled for the policy.                                                               |

## Related

<CardGroup cols={2}>
  <Card title="Model providers" href="/concepts/model-providers" icon="layers">
    Provider configuration and model selection.
  </Card>
  <Card title="Usage tracking" href="/concepts/usage-tracking" icon="chart-line">
    Aurotrone usage and status surfaces.
  </Card>
</CardGroup>
