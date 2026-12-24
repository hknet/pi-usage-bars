# Provider support research

This document records providers considered for usage-bar support. Recheck blocked findings when a provider publishes a new quota, balance, or billing API.

## Qwen Token Plan

**Status:** Blocked for Pi's inference credential — updated 2026-12-24.

As of Pi 1.11.0, Pi registers four Qwen Token Plan provider IDs:

- `qwen-token-plan` (Team, `QWEN_TOKEN_PLAN_TEAM_API_KEY` / `QWEN_TOKEN_PLAN_API_KEY`)
- `qwen-token-plan-cn` (Team China, `QWEN_TOKEN_PLAN_TEAM_CN_API_KEY` / `QWEN_TOKEN_PLAN_CN_API_KEY`)
- `qwen-token-plan-individual` (Individual, `QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY` / `QWEN_TOKEN_PLAN_API_KEY`)
- `qwen-token-plan-individual-cn` (Individual China, added in Pi 1.5.1, `QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY` / `QWEN_TOKEN_PLAN_CN_API_KEY`)

Pi 1.6.0 moved the gateways to `token-plan.maas.qwencloudapi.com` (international) and `token-plan.maas.qianwenaiapi.com` (China). QwenCloud's Token Plan usage documentation still directs users exclusively to the web console (`Analytics > Token Plan`), and no `sk-sp-` API-key-authenticated usage endpoint or quota response header is documented. Alibaba's official Bailian CLI implements `bl usage token-plan --output json`, which reports per-window quota percentages and reset times, but that command requires separate Bailian Console authentication rather than Pi's Token Plan inference key.

Do not estimate account-wide quota from requests observed by this extension: other clients and sessions would make that value incomplete and misleading.

**Recheck when:** QwenCloud / Alibaba Model Studio documents a first-party `sk-sp-` key-authenticated Token Plan usage endpoint or adds quota headers to inference responses, or if we explicitly decide to support a separate Console-authenticated CLI path.

Sources: [QwenCloud Token Plan usage and quota](https://docs.qwencloud.com/token-plan/token-plan-usage-quota), [Bailian CLI `usage token-plan` command](https://github.com/modelstudioai/cli/blob/main/packages/commands/src/commands/usage/token-plan.ts), [Alibaba Model Studio CLI auth docs](https://help.aliyun.com/en/model-studio/cli/installation).

## Baseten

**Status:** Supported as of 2026-08-28.

Pi's `baseten` provider resolves `BASETEN_API_KEY`. Baseten documents `GET https://api.baseten.co/v1/billing/usage_summary`, authenticated with `Authorization: Bearer $BASETEN_API_KEY`, with required UTC `start_date` and `end_date` parameters (maximum range: 31 days). The response reports `credits_used` for dedicated serving, training, and Model APIs. The extension queries the current UTC calendar month and reports the aggregate Credits used; it intentionally does not manufacture a remaining balance or quota percentage.

**Recheck when:** Baseten publishes a first-party balance, budget, or quota API that permits a more complete account indicator.

## Vercel AI Gateway

**Status:** Supported as of 2026-09-24.

Pi's `vercel-ai-gateway` provider resolves `AI_GATEWAY_API_KEY`. Vercel documents `GET https://ai-gateway.vercel.sh/v1/credits`, authenticated with the same API key as a bearer token. The response reports the team's remaining AI Gateway Credits balance and total lifetime spend in USD.

**Recheck when:** Vercel adds defined-period spend or budget fields that provide more actionable detail than lifetime spend.

## Fireworks

**Status:** Supported as of 2026-09-24.

Fireworks documents bearer-key-authenticated account discovery through `GET https://api.fireworks.ai/v1/accounts` and account-wide rated costs through `GET /v1/accounts/{account_id}/billing/summary`. Fireworks states that any key on the target account can use the API. A live redacted test with an ordinary user API key resolved through Pi's `fireworks` provider returned HTTP 200 for account discovery, billing summary, quotas, and the self-scoped usage-cost query. It exposed one accessible account; no credential, account identifier, or raw response was retained.

The extension reports rated spend for the current UTC calendar month from the billing summary. It does not use the `monthly-spend-usd` quota as a budget percentage because validation observed a `9,999,999` default that appears to mean effectively unlimited rather than an actionable budget. Exactly one accessible account is selected automatically. When a key can access multiple accounts, `PI_FIREWORKS_ACCOUNT_ID` must match one of the discovered account IDs; the extension does not guess or aggregate accounts.

**Recheck when:** Fireworks documents an account credit balance or a reliable distinction between explicit spend budgets and effectively unlimited quota values.

## xAI

**Status:** Supported as of 2026-09-24.

xAI documents its billing APIs at `https://management-api.x.ai`, authenticated with a Management Key that is deliberately separate from the normal inference API key or subscription OAuth credential used by Pi's `xai` provider. The extension registers the model-less `pi-usage-bars-xai-management` provider so `/login` can prompt for and store a read-only Management Key through Pi's credential system. `XAI_MANAGEMENT_KEY` remains an optional environment fallback.

A live redacted test with a read-only, team-scoped key returned HTTP 200 for key validation, prepaid balance, current invoice preview, and postpaid spending limits. The extension validates `SCOPE_TEAM`, obtains the team ID internally, and reports the prepaid accounting total as a positive available balance plus `coreInvoice.totalWithCorr` as current billing-cycle spend. It never logs the key, team ID, ACL contents, or raw response. Organization-scoped keys are rejected rather than guessing or aggregating teams.

**Recheck when:** xAI adds team discovery for organization-scoped Management Keys or exposes billing through the ordinary inference credential.

## Meta Muse

**Status:** Blocked — no documented account-usage API found as of 2026-09-24.

Pi 0.86.1 added the `meta` provider with Meta Muse subscription OAuth and `META_API_KEY` authentication. No documented first-party endpoint was found for remaining subscription quota, reset timing, account balance, or spend. Do not infer quota from local requests or use undocumented console endpoints.

## Pi 1.3.0 provider audit (2026-10-20)

Comparing the registered `builtinProviders()` lists in [`pi-ai` 0.87.1](https://github.com/earendil-works/pi/blob/v0.87.1/packages/ai/src/providers/all.ts) and [1.3.0](https://github.com/earendil-works/pi/blob/v1.3.0/packages/ai/src/providers/all.ts) found one new provider, `typesafe`, and the Azure provider rename from `azure-openai-responses` to `azure`. The other built-in provider IDs were already present in the 0.87.1 baseline.

### TypeSafe

**Status:** No documented key-authenticated account-usage endpoint found in the reviewed documentation.

Pi documents `typesafe` as a classifier provider. Classifier models do not appear in `/model`; they are called through the classifier API, so they are not the active chat model this extension monitors. That only prevents active-model footer monitoring; the blocker for account usage reporting is separate. TypeSafe's public `POST /v1/systemone` response reports token usage for that individual request and its docs describe per-organization rate limits and per-token pricing, but no key-authenticated account-level quota, balance, or period-spend endpoint is documented. Summing requests seen by Pi would omit activity from other clients and would not represent account usage.

Sources: [Pi classifier models](https://github.com/earendil-works/pi/blob/v1.3.0/packages/coding-agent/docs/models.md#use-classifier-models), [TypeSafe API](https://docs.typesafe.ai/api/system-one), [TypeSafe model pricing and limits](https://docs.typesafe.ai/models).

### Xiaomi MiMo Token Plan

**Status:** Superseded as of 2026-12-24 — Xiaomi published key-authenticated Finance endpoints and support has been added (fixture-tested); see the [Pi 1.11.0 provider audit](#pi-1110-provider-audit-2026-12-24) below.

Previous audit (2026-10-20): no API-key-authenticated endpoint for remaining/used plan credits or reset time was published at that time.

### GitHub Copilot metrics

**Status:** Not suitable for per-user usage bars through Pi's normal Copilot credential.

GitHub's documented Copilot usage-metrics API returns organization or enterprise reports. The policy must be enabled for the enterprise, and access requires the relevant enterprise/org reporting permissions; the API is not a personal subscription balance or remaining-quota endpoint. Pi resolves a user's Copilot sign-in/token, which does not establish those administrator permissions or an organization context. Supporting enterprise reports would need a separate, explicitly configured admin credential and scope, and would still not provide a user's current personal quota.

Source: [GitHub Copilot usage metrics API](https://docs.github.com/en/rest/copilot/copilot-usage-metrics).

## Pi 1.11.0 provider audit (2026-12-24)

Comparing `getBuiltinProviders()` in `pi-ai` 1.5.2 (43 providers) and 1.11.0 (44 providers) found one newly added provider ID, `google-ai-ultra` (added in Pi 1.9.0; registered separately from `builtinProviders()` because Google approves each app's OAuth client individually), and gateway host updates for the four `qwen-token-plan*` providers (Pi 1.6.0). All 15 currently supported providers kept their default inference hosts unchanged.

Re-auditing the unsupported providers in Pi 1.11.0 led to adding support for **Mistral**, **OpenCode Go**, **Radius**, and **Xiaomi MiMo** (pay-as-you-go + three Token Plan regions), leaving **Together AI** as a follow-up candidate.

### Providers added in the Pi 1.11.0 cycle

#### Mistral (`mistral`) — live-verified

**Status:** Supported as of 2026-12-24 (live redacted test completed).

A live redacted test with a standard `MISTRAL_API_KEY` resolved through Pi's `mistral` provider returned HTTP `200` on `GET /v1/billing/subscription`, `GET /v1/billing/budget`, and `GET /v1/billing/spending-limits/me` using `Authorization: Bearer` alone (no `DashboardContextAuth` header required). The live responses confirmed native JSON numbers and booleans (unlike the stringified doc examples), an `included` boolean on `api_budget`, and that `subscription.payg_enabled` reports API pay-as-you-go status while `api_budget.payg_enabled` stays `false` (Mistral documents it as meaningful only for Vibe).

The extension reads `api_budget` exclusively (never `vibe_budget`, because third-party harnesses consume API usage) plus any applicable `api`/`all` spending limits from `spending-limits/me` (requiring a single `api_keys` entry before reading key-level limits so another key's limit is never attributed). Pay-as-you-go accounts with no included API allowance and no spending limit render a neutral status notice rather than a fabricated percentage. Mistral's Enterprise-only Admin API (`GET /v1/admin/usage`) is not used.

**Recheck when:** Mistral publishes a key-authenticated prepaid credit-balance endpoint for pay-as-you-go accounts or graduates the Beta Billing endpoints.

Sources: [Mistral Beta Billing API](https://docs.mistral.ai/api/endpoint/beta/billing.md), [Mistral Admin API usage metrics](https://docs.mistral.ai/admin/admin-api/usage-metrics.md).

#### OpenCode Go (`opencode-go`) — fixture-tested

**Status:** Supported as of 2026-12-24 (implemented from documented first-party schema; fixture-tested, live redacted verification pending).

OpenCode documents `GET https://opencode.ai/inference/go/v1/usage` with `Authorization: Bearer <token>` using Pi's existing `OPENCODE_API_KEY`. The response exposes three quota windows (`rolling` 5-hour, `weekly`, and `monthly`), each with `status`, `percent` (`0`–`100`), and `resetsAt` (ISO 8601). The extension renders all three windows via an optional `monthly` quota lane on `UsageData`. Keys without an active Go subscription receive HTTP `403` with `error.type === "EntitlementError"`, rendered as a neutral notice because Pi shares `OPENCODE_API_KEY` with pay-per-use OpenCode Zen (`opencode`). Route detection is scoped strictly to `opencode-go` so Zen models on `opencode.ai` never display Go quota.

Source: [OpenCode Go usage documentation](https://opencode.ai/docs/console/go/#usage).

#### Radius (`radius`) — fixture-tested

**Status:** Supported as of 2026-12-24 (implemented from public OpenAPI 3.1 specification; fixture-tested, live redacted verification pending for OAuth and `RADIUS_API_KEY` scopes).

Radius publishes its OpenAPI 3.1 schema at `https://radius.pi.dev/v1/openapi.json`, documenting `GET /v1/context`, `GET /v1/organizations/{organizationId}/billing`, and `GET /v1/organizations/{organizationId}/billing/membership` under `x-radius-auth` (`type: "bearer"`, `scopes: ["gateway"]`, `roles: ["owner", "admin", "member"]`). When `actor.principal_id` matches an active membership seat, the extension renders a monthly USD quota bar and reset time alongside the organization's pay-as-you-go balance and current-month/lifetime spend; pay-as-you-go and service accounts render balance and spend without a fabricated percentage.

**Security:** Pi 1.11.0 binds Radius OAuth credentials to their configured gateway origin (`PI_RADIUS_GATEWAY`). This extension fixes Radius usage requests to `https://radius.pi.dev` (no env endpoint override) and skips non-`radius.pi.dev` routes so a credential issued for one gateway is never sent to another origin.

Sources: [Radius OpenAPI 3.1 specification](https://radius.pi.dev/v1/openapi.json), [Radius Membership docs](https://radius.earendil.com/radius-docs/membership.md), [Radius Service accounts and API keys](https://radius.earendil.com/radius-docs/service-accounts.md).

#### Xiaomi MiMo (`xiaomi`) and Xiaomi MiMo Token Plan (`xiaomi-token-plan-cn`, `xiaomi-token-plan-ams`, `xiaomi-token-plan-sgp`) — fixture-tested

**Status:** Supported as of 2026-12-24 (implemented from documented Finance schemas; fixture-tested, live redacted verification pending for `sk-`, personal `tp-`, and Team `ttp-` keys across regions).

Since the 2026-10-20 audit, Xiaomi published key-authenticated Finance endpoints supporting `Authorization: Bearer <key>`:

- Pay-as-you-go (`xiaomi`, `XIAOMI_API_KEY` `sk-`): `GET https://api.xiaomimimo.com/v1/platform/balance` returns `is_available` and `balance_infos[]` (`currency`, `cash_balance`, `gift_balance`, `frozen_balance`, `credit_limit`, `credit_available`, `total_available`).
- Token Plan (`xiaomi-token-plan-{cn,ams,sgp}`, personal `tp-` key): `GET https://token-plan-{cn,ams,sgp}.xiaomimimo.com/v1/platform/token_plan` returns `period` (`start_at`, `end_at` in UTC `YYYY-MM-DD HH:mm:ss`) and `quota` (`total_credits`, `used_credits`, `remaining_credits`). Team Edition `ttp-` key support on `/v1/platform/token_plan` is not yet documented.

Sources: [Xiaomi Query Account Balance](https://mimo.mi.com/docs/en-US/api/asset/balance-get.md), [Xiaomi Query Token Plan Credits](https://mimo.mi.com/docs/en-US/api/asset/credits-get.md).

### Follow-up candidate

#### Together AI (`together`)

**Status:** Follow-up — documented OpenAPI 3.1 current-month project spend endpoint, with caveats to verify first.

Together documents `GET https://api.together.ai/v1/billing/usage` authenticated with a project API key (`tgp_v1_`, the inference key Pi uses via `TOGETHER_API_KEY`), returning paginated UTC daily or hourly line items with USD `cost` values (organization-wide `GET /v1/org/billing/usage` requires a separate non-inference `tgo_v1_` key). Baseten and Fireworks establish precedent for reporting current-month spend without a balance API.

**Caveats to verify before implementing:** Results cover only the key's project (excluding other projects and unattributed org charges); daily granularity covers finalized days through yesterday UTC while hourly granularity covers through the last completed hour at ~24x row volume; responses are cursor-paginated (`next_cursor`) and must be bounded; and the OpenAPI spec lists HTTP `404` when the endpoint is not enabled for an organization.

Sources: [Together Get project billing usage](https://docs.together.ai/reference/billing-usage.md), [Together Manage API keys](https://docs.together.ai/docs/administration/api-keys.md).

### Blocked or unsuitable providers reviewed for Pi 1.11.0

- **Google AI Ultra (`google-ai-ultra`):** Newly added in Pi 1.9.0 as a fixed 30-day pilot (through 2027-01-09) using `POST /v1beta/interactions:createPerUserQuota` with scope `generative-language.peruserquota`. Google's official FAQ states *"A usage meter is coming soon"*, and the `generativelanguage.googleapis.com` `v1beta` discovery document exposes no quota/usage endpoint; quota exhaustion is reported only via HTTP `429` error bodies. Recheck when Google publishes a documented usage endpoint. Sources: [Google AI Ultra in coding agents](https://aistudio.google.com/docs/google-ai-plan-in-other-apps.md), [Google AI Ultra pilot guide](https://aistudio.google.com/learn/use-google-ai-ultra-in-coding-tools.md).
- **OpenCode Zen (`opencode`):** Prepaid pay-per-use Console balance has no documented balance endpoint in OpenCode Console API v2. `GET https://opencode.ai/console/api/v2/usage/export` exports workspace-wide CSV (`7d`/`30d`/`90d`) and requires `usage:read` plus an owner or admin role (regular member keys return `403`). Recheck if OpenCode adds a credit-balance or member-accessible JSON spend endpoint. Sources: [OpenCode Console Public API](https://opencode.ai/console/api/v2/llms.txt), [OpenCode Usage export API](https://opencode.ai/docs/console/api/usage-export/).
- **OpenAI (`openai`):** Sign in with ChatGPT (`openai` OAuth) requests an access token scoped to `resource: https://api.openai.com/v1` (`chatgpt.tokens.use.direct`) and has no documented first-party quota endpoint on `api.openai.com` (unlike `openai-codex` on `chatgpt.com`). OpenAI's `/v1/organization/costs` requires a separate organization Admin API key rather than an inference key.
- **Groq (`groq`) & Cerebras (`cerebras`):** Neither API reference documents an account balance, credit, or billing-spend endpoint (Cerebras `/metrics` returns Prometheus operational metrics for dedicated endpoints). Sources: [Groq API reference](https://console.groq.com/docs/api-reference), [Cerebras docs index](https://inference-docs.cerebras.ai/llms.txt).
- **Hugging Face (`huggingface`):** `GET /api/organizations/{name}/billing/usage/inference` is Enterprise-plan-only and requires an organization name and billing-read permission; no personal PRO credit-balance endpoint is documented for `HF_TOKEN`. Source: [Hugging Face Inference Providers pricing and billing](https://huggingface.co/docs/inference-providers/en/pricing).
- **Cloudflare AI Gateway & Workers AI (`cloudflare-ai-gateway`, `cloudflare-workers-ai`):** Unified Billing credits are shown in the dashboard with no documented balance API; the GraphQL Analytics API (`aiGatewayRequestsAdaptiveGroups`) requires `Account Analytics Read` permission and explicitly documents that cost is a sampled token-based estimate rather than authoritative billing state. Sources: [Cloudflare AI Gateway Unified Billing](https://developers.cloudflare.com/ai-gateway/features/unified-billing/index.md), [Cloudflare AI Gateway Analytics](https://developers.cloudflare.com/ai-gateway/observability/analytics/index.md).
- **NVIDIA NIM (`nvidia`) & Ant Ling (`ant-ling`):** No documented key-authenticated balance, quota, or billing-spend endpoint found.
- **Cloud-platform and previously audited providers:** `amazon-bedrock`, `azure`, `google`, `google-vertex`, `meta`, `github-copilot`, and `typesafe` remain unsuitable or blocked for the reasons documented above (cloud billing IAM separation or no documented first-party account-usage API).

## Acceptance criteria for a new provider

A provider is suitable when a documented first-party API or response header supplies at least one meaningful account-level value:

- quota consumed or remaining, ideally with a reset time;
- account balance or credits; or
- spend for a defined billing period.

Authentication must work through Pi's provider credential API. The extension must not import browser cookies, scrape console pages, estimate account-wide usage from local traffic, or send credentials to third-party services.
