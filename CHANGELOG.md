# @openrouter/ai-sdk-provider

## 3.2.0

### Minor Changes

- [#518](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/518) [`32fd6d9`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/32fd6d93c1782d85bef14eaeaf70eb55a596bfdd) Thanks [@taku0](https://github.com/taku0)! - Support `reasoning` parameter introduced in AI SDK v7

- [#564](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/564) [`1b22b05`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/1b22b05352cb0f9243a6c3fdd326038dd3705544) Thanks [@louisgv](https://github.com/louisgv)! - Add `openrouter.decisionModel()` as the preferred name for the Decisions API model. It shares one implementation with `evaluationModel()`, which is kept as the AI SDK-compatible name (the AI SDK calls `evaluationModel()` when resolving string model IDs through a default provider).

- [#636](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/636) [`9f6ca11`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f6ca117194725fe57f6922ff5377bb5ae839384) Thanks [@mattapperson](https://github.com/mattapperson)! - Align `decisionModel()` / `evaluationModel()` with the decision model spec in `ai` 7.0.144 and later, where passing the model to `experimental_decide` was a type error.

  - Implement `doDecide`; `doEvaluate` is kept as an alias for older `ai` releases.
  - Support `box` questions and answers, and return `refusal` answers instead of failing to parse the response, so `decide()` throws its refusal error.
  - Make `instructions` optional on `boolean`, `choice`, and `score` questions and allow one-sided `boolean` criteria. Whether a question may omit them depends on the model, so the API decides. A `box` question without `instructions` and a `score` question with a `null` level are still rejected before a request is sent.
  - Report `maxOutputTokens` and `reasoning` as `unsupported` warnings, since the Decisions API has neither.
  - Add response `annotations` and the usage `costDetails`, `inputTokensDetails`, and `isByok` to `providerMetadata.openrouter`.

  The `ai` peer dependency is now `^7.0.144` (was `^7.0.0`), and the optional `@ai-sdk/provider` and `@ai-sdk/provider-utils` peers are raised to the versions that release pins (`^4.0.30` and `^5.0.63`). Decision types in earlier `ai` releases predate `box` and `refusal`, so the model no longer type-checks against them.

- [#630](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/630) [`d9abf2b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d9abf2bf3cae8a0cca426f9856b7a071bbfcde1f) Thanks [@mattapperson](https://github.com/mattapperson)! - Declare `@ai-sdk/provider` and `@ai-sdk/provider-utils` as optional `peerDependencies` (#621). The published type declarations import both, but they were undeclared, so under strict layouts (pnpm with `hoist=false` or the global virtual store) the imports failed with `TS2307` or silently degraded provider types to `any`.

  As optional peers, the type imports now resolve to the exact `@ai-sdk/provider` / `@ai-sdk/provider-utils` copies that your installed `ai` version pins, so `generateText({ model: openrouter.chat(...) })` and friends type-check with `skipLibCheck: false` on every supported `ai` version (`^7.0.0`; checked against 7.0.0, 7.0.103 and latest) under npm, pnpm (isolated, hoisted, global virtual store) and pnpm with `auto-install-peers=false`. You do not need to install either package yourself; `ai` already brings them. The runtime JS still bundles both packages, so runtime behavior is unchanged.

- [#643](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/643) [`7a235a4`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7a235a4cad7624ed60db913b96f5f0f6bd8c8d33) Thanks [@sunwrobert](https://github.com/sunwrobert)! - Support signed image URL responses (`data[].url`, `data[].media_type`, and `expires_at`) in `imageModel()`, downloading image bytes into `Uint8Array` outputs and exposing per-image `url`, `mediaType`, and `expiresAt` in `providerMetadata.openrouter.images`.

- [#628](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/628) [`7225bf9`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7225bf9bf36691ac714e73fbd3a92a756c671023) Thanks [@mattapperson](https://github.com/mattapperson)! - Chat and completion models now shallow merge `provider` routing preferences instead of replacing them, matching the image model (#551) and embedding model (#632). Fixes #587.

  Plain-object `provider` values are merged in ascending precedence order (later wins):

  - Chat: `settings.provider` < factory `extraBody.provider` < model `extraBody.provider` < `providerOptions.openrouter.provider`.
  - Completion: factory `extraBody.provider` < model `extraBody.provider` < `providerOptions.openrouter.provider` (completion settings have no typed `provider` field).

  The merge is shallow: only top-level keys are combined. Nested values are replaced, not merged, so arrays such as `order`, `only` and `ignore` and objects such as `max_price` come from the highest-precedence source that sets them. For example, configured `{ only: ['a', 'b'], ignore: ['c'] }` plus call-time `{ only: ['c'] }` sends `{ only: ['c'], ignore: ['c'] }`. Non-object values (arrays, primitives, and `null` outside of `providerOptions`) are ignored and never sent as `provider`.

  **Behavior change:** a call-time `providerOptions.openrouter.provider` no longer wholesale replaces the configured routing. A model configured with `provider: { order: ['google'], allow_fallbacks: false, sort: 'price' }` and called with `providerOptions.openrouter.provider = { order: ['anthropic'] }` now sends `{ order: ['anthropic'], allow_fallbacks: false, sort: 'price' }`. To change a configured key at call time, set it explicitly (e.g. `allow_fallbacks: true`). To drop all configured routing for one call, pass `providerOptions.openrouter.provider = null`, which omits `provider` from the request entirely.

  **Behavior change (image and embedding):** `providerOptions.openrouter.provider = null` previously was ignored by the image model (since #551) and the embedding model (since #632), keeping the configured routing. It now clears provider routing for that call, consistent with chat and completion. Non-object `extraBody.provider` values are also no longer forwarded by the image model.

- [#553](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/553) [`59fe494`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/59fe4942033bbfe296f47b7a806a72b73b512778) Thanks [@warun7](https://github.com/warun7)! - Implement `rerankingModel` on the provider. `createOpenRouter()` and the default `openrouter` instance now expose `rerankingModel(modelId, settings?)`, which calls the OpenRouter `/rerank` endpoint and works with the AI SDK `rerank()` function. Previously the method existed in the typings but was undefined at runtime.

- [#552](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/552) [`5577361`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/55773610ffb0b6d058edcc05f4c5dab6892c9da5) Thanks [@warun7](https://github.com/warun7)! - Forward image part `providerOptions.openrouter.imageDetail` (`'auto' | 'low' | 'high'`) as `image_url.detail`

- [#641](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/641) [`7b07f13`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7b07f138e005cee75d2ed8860cd59913bf8059f7) Thanks [@Robinnnnn](https://github.com/Robinnnnn)! - Add `transcriptionModel(modelId, settings?)` and `speechModel(modelId, settings?)` to the provider. They call the OpenRouter `/audio/transcriptions` and `/audio/speech` endpoints and work with the AI SDK `transcribe()` and `generateSpeech()` functions. Transcription supports word and segment timestamps (`verbose_json`), `language`, `diarize`, `keyterms` and other provider options via `providerOptions.openrouter`.

- [#584](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/584) [`9a47373`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9a4737333e201df0497cd7aeacc84278fc1e03cd) Thanks [@LukasParke](https://github.com/LukasParke)! - Forward video file parts' `providerOptions.openrouter.videoProcessing` (`'agentic' | 'static'`) as `video_url.processing`

- [#526](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/526) [`d8edda0`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d8edda07b62de696d613ae0115823382465665cd) Thanks [@Leonezz](https://github.com/Leonezz)! - Implement `WORKFLOW_SERIALIZE` / `WORKFLOW_DESERIALIZE` hooks on the chat and completion language models so model instances can be used with `@ai-sdk/workflow` durable execution. Fixes the `WorkflowRuntimeError: Failed to serialize step arguments` thrown when a model is passed as a durable step argument (#525).

  Secrets are never written to workflow storage. Only `modelId`, settings, `baseURL`, `compatibility`, `extraBody` and the `appName` / `appUrl` headers (`X-OpenRouter-Title`, `HTTP-Referer`) are persisted; all other custom headers are dropped and the SDK user agent is re-applied on restore. A restored model re-reads its API key from `OPENROUTER_API_KEY` at request time, and a model created with BYOK `api_keys` throws a clear error at request time instead of silently falling back to OpenRouter credits.

### Patch Changes

- [#585](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/585) [`b76b19b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b76b19b83edfe26d4e4bb3d66baed1cb62d81f76) Thanks [@LukasParke](https://github.com/LukasParke)! - Honour part-level `cacheControl` on assistant text parts instead of silently dropping it, consistent with user messages. When an assistant text part carries cache control, the assistant `content` is sent as an array of text blocks with `cache_control` on that specific block; otherwise the content stays a plain string. Message-level assistant cache control is unchanged (related to #498).

- [#566](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/566) [`b701273`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b7012730f1123d0ecc2a56212796b4a0d7eac3ff) Thanks [@pedro757](https://github.com/pedro757)! - Accept `max` in the reasoning effort type so supported models can use it through typed model settings and provider options without an `extraBody` workaround.

- [#636](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/636) [`9f6ca11`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f6ca117194725fe57f6922ff5377bb5ae839384) Thanks [@mattapperson](https://github.com/mattapperson)! - Throw an `APICallError` when a non-streaming chat response reports a provider failure on the choice (`choices[0].error`, sent with HTTP 200 and `finish_reason: "error"`), the same way a top-level `error` body is already handled. Before, the partial output was returned as a successful result. The error message includes the upstream provider's detail when the API sends it, as for HTTP errors. The error has `statusCode: 200`, the API's error object in `data`, and the full response, including any partial output, in `responseBody`.

- [#577](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/577) [`4013aa7`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/4013aa76cbd5b668d3f9f401d8d8bc46c83b6afb) Thanks [@5h0ov](https://github.com/5h0ov)! - Fix `decisionModel()` / `evaluationModel()` with `ai` 7.0.133 and later, which wrap decision state in typed parts that were forwarded to the Decisions API as-is. Text and json parts are now unwrapped and image file parts are sent as `image_url` entries, while raw state from older `ai@7` releases is passed through unchanged.

- [#629](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/629) [`7c32628`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7c32628542eb37587f3af2c9a0737fd1bbe507a5) Thanks [@mattapperson](https://github.com/mattapperson)! - Finalize streamed tool calls only once the stream completes. Previously a `tool-call` was emitted as soon as the accumulated arguments happened to parse as JSON, so an upstream that closed the root object early (valid JSON prefix followed by more fragments) produced a silently truncated tool call followed by stray `tool-input-delta` parts. Tool calls are now emitted at the end of the stream with their full arguments, so malformed input reaches the AI SDK's tool-call error handling and `experimental_repairToolCall`. Every tool call is still emitted exactly once, including when the stream ends without a `finish_reason`.

  Timing change: `tool-input-start` / `tool-input-delta` still stream as arguments arrive, but the `tool-input-end` and `tool-call` parts (and therefore a tool's `onInputAvailable` callback and the UI `tool-input-available` state) now fire at the end of the model stream rather than mid-stream. With ai@7, tool execution timing is unchanged, since tools already run after the model call ends.

  Streamed tool-call parsing is also hardened:

  - Tool-call deltas without an `index` are now handled: a delta with a new `id` (or a function name) starts a new tool call, and other deltas continue the most recent one. Previously such tool calls were never emitted.
  - A delta that reuses an existing `index` with a different `id` starts a new tool call instead of being concatenated onto the previous one.
  - An identical resend of already complete JSON arguments is ignored instead of producing `{"a":1}{"a":1}`.
  - Tool calls that are dropped because their arguments are incomplete (e.g. `length` or `error` finish) now get a closing `tool-input-end`, so UI parts do not stay in the input-streaming state.

- [#636](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/636) [`9f6ca11`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f6ca117194725fe57f6922ff5377bb5ae839384) Thanks [@mattapperson](https://github.com/mattapperson)! - Forward the AI SDK `dimensions` call option of `embed` / `embedMany` to the `/embeddings` request. It was dropped, so the model returned its default vector size. `providerOptions.openrouter.dimensions` still takes precedence.

- [#632](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/632) [`087abdf`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/087abdf3ae7f3b8d7e1eb5d07b8f6036f2b43964) Thanks [@mattapperson](https://github.com/mattapperson)! - Forward call-time `providerOptions.openrouter` in the embedding model (`embed` / `embedMany`). Options such as `provider`, `user`, `dimensions` and `input_type` were previously ignored. Provider routing preferences are now shallow merged from model settings, `extraBody` and `providerOptions` (later wins) instead of `extraBody.provider` replacing `settings.provider` (related to #616).

- [#636](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/636) [`9f6ca11`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f6ca117194725fe57f6922ff5377bb5ae839384) Thanks [@mattapperson](https://github.com/mattapperson)! - Map the `error` finish reason to the AI SDK `error` finish reason instead of `other`. A response that ends with `error` and contains tool calls is no longer reported as `tool-calls`, so the AI SDK does not execute those tool calls and a multi-step loop stops at that step.

- [#547](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/547) [`92961e4`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/92961e42dfef9254b73a27bbf96f262d91f34cee) Thanks [@warun7](https://github.com/warun7)! - fix: prevent assigning undefined keys during streaming reasoning_details accumulation (#540)

- [#627](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/627) [`396792a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/396792a0427077909d6c2e6ed1ec5588c0edd065) Thanks [@mattapperson](https://github.com/mattapperson)! - Fix unhandled `AbortError` rejection when a streaming response is cancelled after its source has already errored (e.g. an aborted fetch)

  Also stop reporting a spurious `Controller is already closed` error through the stream error handler when a stream is cancelled while a read is in flight.

- [#575](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/575) [`9ded35b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9ded35b74ff4a498cd67c80a2bf02ff0534a9b60) Thanks [@cpruijsen](https://github.com/cpruijsen)! - Forward complete-but-invalid streamed tool arguments to the AI SDK instead of replacing them with `'{}'` in the stream flush path. The SDK can now surface the model's real payload via `InvalidToolInputError` and run `experimental_repairToolCall`; `'{}'` is only substituted when nothing was streamed (no-argument tool calls).

- [#548](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/548) [`f54b359`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f54b359f6f9bea44910b470f28713c50e1d52a08) Thanks [@warun7](https://github.com/warun7)! - Forward tool `strict` setting to function definitions in API requests

- [#636](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/636) [`9f6ca11`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f6ca117194725fe57f6922ff5377bb5ae839384) Thanks [@mattapperson](https://github.com/mattapperson)! - Declare `supportsFileInputs: true` and `supportsMaskInputs: false` on the image model, matching what `doGenerate` already does with `files` and `mask`.

- [#586](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/586) [`cd86f5d`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/cd86f5da5cc975a978218358f6b9abbe0b036226) Thanks [@LukasParke](https://github.com/LukasParke)! - Stop re-parsing the whole accumulated tool-call arguments on every streamed delta. A small incremental scanner now only lets the provider attempt a JSON parse once the arguments may be complete, removing quadratic CPU use for large streamed tool inputs. Emitted events are unchanged.

- [#613](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/613) [`713699a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/713699ac9f73ffb1441dca98cbfece043ab9fd51) Thanks [@nihar-pawade](https://github.com/nihar-pawade)! - fix: extract base64 from data URLs without running a regex over the payload, which could throw "Maximum call stack size exceeded" on large generated images. Only the data URL header (before the first comma) is now parsed, which also changes a few edge cases: data URLs with parameters (e.g. `data:image/png;charset=utf-8;base64,...`) are now decoded, payloads containing line breaks are now returned instead of the whole URL, a comma in the media type is no longer accepted, and the media type of a generated image is read from the header only.

- [#551](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/551) [`bacdd1a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/bacdd1afc9f11caebc5708a936d7200a1e0f116a) Thanks [@warun7](https://github.com/warun7)! - Merge runtime provider routing options with configured image model provider preferences

- [#550](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/550) [`a76ca9f`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/a76ca9ff8e2d49dbe24a9e32d92e8098ccaab75e) Thanks [@warun7](https://github.com/warun7)! - Preserve `is_byok` as `isByok` in `providerMetadata.openrouter.usage`

- [#549](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/549) [`d9d01b5`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d9d01b50f4802feca2ced9876364116315f6cb57) Thanks [@warun7](https://github.com/warun7)! - Declare specificationVersion 'v4' and embeddingModel on provider object returned by createOpenRouter

- [#569](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/569) [`89cf032`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/89cf032d1bc4ffc3ad68e273aea32741f6738361) Thanks [@1fanwang](https://github.com/1fanwang)! - Report a stream that ends before a tool call's arguments are complete as an error that keeps the raw arguments, instead of finishing with an empty `{}` tool call.

  Behaviour change: a stream is only treated as complete when it carries a `finish_reason` or a usage chunk. Against non-OpenRouter OpenAI-compatible endpoints in the default `compatible` mode (where `include_usage` is not sent), a no-argument tool call (empty `arguments`) that arrives with no `finish_reason` and no usage chunk is now reported as an error instead of a `{}` tool call.

- [#583](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/583) [`5fe77f6`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/5fe77f6c79d16ff025fc22c3fae228ba256a6659) Thanks [@LukasParke](https://github.com/LukasParke)! - Fix streaming: keep separately signed `reasoning.text` blocks (e.g. multiple Anthropic thinking blocks in one answer) as separate `reasoning_details` entries instead of merging them under the first signature, which made replay fail with "Invalid signature in thinking block".

- [#517](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/517) [`b5f253f`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b5f253f74b3d158e86f213d0087c4de98d3d3277) Thanks [@noobshow](https://github.com/noobshow)! - Support `cache_control` on a tool's `providerOptions` (`openrouter` or `anthropic` namespace, snake_case or camelCase, same resolution as message-level cache control). It is now attached to that tool's entry in the outgoing `tools` array.

  Tool-level `cache_control` is passed through as-is. OpenRouter does not document it for the OpenAI-format `tools` array; Anthropic supports it on the last tool definition, so place the breakpoint there. `OpenRouterCacheControl` now also types the optional `ttl` (`'5m' | '1h'`), which was already passed through.

- [#536](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/536) [`0ad203a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/0ad203a0e50a40a8237f2da0a5a0ea2f619f3404) Thanks [@shoemoney](https://github.com/shoemoney)! - Fix completion model under AI SDK v7: accept the default toolChoice and emit text-start/text-delta/text-end lifecycle events

## 3.1.0

### Minor Changes

- [#562](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/562) [`4020201`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/40202018e80b6e1175fc5f46cd8704217b186273) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add `openrouter.evaluationModel()` backed by the OpenRouter Decisions API (`/api/alpha/decisions`), so `experimental_evaluate` from `ai@7.0.103+` runs boolean, choice, and score questions through OpenRouter. Probabilities are mapped onto the AI SDK answer shapes with the API's two-decimal rounding declared on the result, and per-answer confidence, score legends, and cost are exposed under `providerMetadata.openrouter`. Model settings accept `user`, `provider`, `session_id`, `trace`, and `extraBody`; call-level `providerOptions.openrouter` is validated and merged into the request body without being able to override `model`, `state`, or `questions`. A new `decisionsBaseURL` provider setting configures the Decisions endpoint for proxies whose `baseURL` does not end in `/v1`. The `ai` peer dependency range is unchanged; only `evaluationModel()` requires `ai@7.0.103+`.

### Patch Changes

- [#521](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/521) [`b96b207`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b96b20799eadeb72a180ef021b85254fc1500746) Thanks [@christineschen](https://github.com/christineschen)! - Update to latest AI SDK v7 packages and expand test coverage

## 3.0.0

### Major Changes

- [#511](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/511) [`0c90b8b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/0c90b8b58ad70923da95f594eeec79cb2bf6600e) Thanks [@Shreyaan](https://github.com/Shreyaan)! - Support Vercel AI SDK v7 as a v7-only major release.

  This is a breaking change because the provider now peers on `ai@^7.0.0`, requires Node.js 22 or newer, and publishes ESM-only output. The provider, language, embedding, image, and video model implementations now target the `@ai-sdk/provider@4` V4 interfaces, with V4 file payloads and provider-defined tool factories.

  Consumers should upgrade to `ai@7`, run on Node.js 22+, and import this package from ESM. Usage accounting follows the AI SDK v7 shape: cached input tokens are exposed via `usage.inputTokenDetails.cacheReadTokens`, and reasoning tokens are exposed via `usage.outputTokenDetails.reasoningTokens`. OpenRouter-specific cost, BYOK, reasoning details, annotations, and cache-control metadata remain available under `providerMetadata.openrouter`.

## Unreleased

### Major Changes

- feat: support Vercel AI SDK v7.

  This release line is v7-only: it peers on `ai@^7.0.0`, requires Node.js 22 or newer, and publishes ESM-only output. The provider now implements the `@ai-sdk/provider@4` V4 provider/model interfaces across chat, completion, embedding, image, and video models.

  Usage accounting is mapped to the AI SDK v7 token detail shape: cached input tokens are available through `usage.inputTokenDetails.cacheReadTokens`, and reasoning tokens are available through `usage.outputTokenDetails.reasoningTokens`. OpenRouter-specific cost, BYOK, reasoning details, annotations, and cache-control metadata continue to be exposed through `providerMetadata.openrouter`.

## 2.10.0

### Minor Changes

- [#513](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/513) [`384f3c8`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/384f3c81fad1099d56203c0f672f57d9f3ed7b93) Thanks [@Robinnnnn](https://github.com/Robinnnnn)! - Switch image generation to dedicated `/api/v1/images` endpoint

  Migrates `OpenRouterImageModel` from the legacy chat completions path (`/chat/completions` with `modalities: ["image", "text"]`) to OpenRouter's dedicated image generation endpoint (`/images`).

  **Request changes:**

  - Sends `{ model, prompt, n, size, aspect_ratio, seed, input_references }` directly instead of wrapping in a chat messages array
  - `files` are mapped to `input_references` (array of `{ type: "image_url", image_url: { url } }`) instead of inline message content parts
  - `aspectRatio` maps to `aspect_ratio` (was `image_config.aspect_ratio`)
  - `size` and `n` are now passed through (previously emitted warnings)

  **Response changes:**

  - Parses `{ created, data: [{ b64_json }], usage }` instead of `{ choices: [{ message: { images } }] }`
  - `maxImagesPerCall` updated from 1 to 10 (the new endpoint supports batch generation)

## 2.9.1

### Patch Changes

- [#506](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/506) [`e9cff3a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/e9cff3a79d262088bc4c6a29a9dd5cb0fc6de763) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Send `content: null` instead of `content: ""` for assistant messages that contain only tool calls. Fixes AWS Bedrock Nova rejecting requests with "The text field in the ContentBlock object is blank."

## 2.9.0

### Minor Changes

- [#486](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/486) [`82e8014`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/82e8014d2f82325db64e5eb6bf99a0cf781dafef) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add `structuredOutputs.strict` setting to opt out of `response_format.json_schema.strict` (issue #483).

  Previously the SDK hardcoded `strict: true` whenever a JSON schema response format was used, which made it impossible to route requests to providers that don't advertise support for strict json_schema. Models like `moonshotai/kimi-k2.6` (routed through Parasail/Venice/Io Net) returned HTTP 404 "No endpoints available matching your guardrail restrictions and data policy" because the strict flag eliminated every eligible endpoint.

  Users can now opt out per-model:

  ```ts
  const model = openrouter.chat("moonshotai/kimi-k2.6", {
    structuredOutputs: { strict: false },
  });
  ```

  The default remains `strict: true` for backward compatibility.

### Patch Changes

- [#485](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/485) [`bf664b1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/bf664b188e773cbe78c12a3f674062e2f6d86082) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix `supportedUrls['image/*']` regex to accept image URLs with query strings or fragments (e.g. `https://cdn.example.com/photo.png?height=200`, `.../photo.webp#frag`). Previously the `$` anchor on the extension caused such URLs to be treated as unsupported, forcing the AI SDK runtime to download and base64-inline them, which bloated conversation history and inflated token usage.

- [#489](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/489) [`bb2d4cb`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/bb2d4cb254c1d69dbafd615aba96ff28b2b4261f) Thanks [@0age](https://github.com/0age)! - fix: stop emitting duplicate `tool-call` events when a trailing-whitespace argument delta arrives after a complete tool call

  In the streaming chat handler, the merge-into-existing-tool-call path enqueues a `tool-call` stream event whenever the accumulated `function.arguments` is parsable JSON. Because `JSON.parse` accepts trailing whitespace, any subsequent argument delta for the same tool-call `index` (e.g. a stray space, newline, or closing-token chunk) leaves the arguments parsable and would re-trigger the emit, producing a second `tool-call` event with the same `toolCallId`. Downstream tool runners (e.g. Vercel AI SDK `streamText`) then execute the tool twice. Observed in production with `moonshotai/kimi-k2.6` via OpenRouter, where the user-visible effect was every outbound message being delivered twice.

  **`src/chat/index.ts`:**

  - Merge-path `tool-call` emit is now gated on `!toolCall.sent`, mirroring the new-path behavior. The `sent` flag was already being set after the first emit but was never read on this path.

  **`src/chat/index.test.ts`:**

  - Adds a regression test that streams a complete tool call followed by a trailing-whitespace-only argument delta for the same `index` and asserts exactly one `tool-call` event is emitted.

## 2.8.1

### Patch Changes

- [#487](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/487) [`4588197`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/4588197ee1ccd249fdba0d4ad232482203b2a105) Thanks [@louisgv](https://github.com/louisgv)! - fix: preserve empty reasoning_details arrays in multi-turn conversations

  Some providers (notably DeepSeek V4 in thinking mode) return `reasoning_details: []`
  on turns where they produced no visible reasoning tokens. They require this empty array
  to be sent back in subsequent requests to maintain conversation state; omitting it
  causes 4xx errors on follow-up turns.

  **`src/chat/index.ts`:**

  - Stream finish event now always sets `openrouterMetadata.reasoning_details`, even when
    the accumulated array is empty (previously guarded by `length > 0`).
  - Both `reasoning-end` emit sites now always include `providerMetadata.openrouter.reasoning_details`,
    removing the `length > 0` ternary that would drop the field entirely.

  **`src/chat/convert-to-openrouter-chat-messages.ts`:**

  - `candidateReasoningDetails` selection now uses `Array.isArray(messageReasoningDetails)`
    instead of `messageReasoningDetails.length > 0` — an explicit `[]` is now treated as
    "metadata was provided" rather than "metadata was absent", and no longer falls through
    to `findFirstReasoningDetails`.
  - The top-level `if (candidateReasoningDetails)` guard no longer requires `length > 0`;
    an empty candidate array still triggers the dedup/signature-filter block.
  - `finalReasoningDetails` is now always set to `uniqueDetails` (the deduplicated array),
    never collapsed to `undefined`. When all entries were duplicate or signature-stripped,
    the empty array is preserved as a meaningful signal.
  - `effectiveReasoning` still requires `finalReasoningDetails.length > 0` — reasoning
    text is never sent alongside an empty details array.

## 2.8.0

### Minor Changes

- [#479](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/479) [`e381895`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/e381895d7f6189d14f5ef34df36f6ac190fb8410) Thanks [@abhinav-pola](https://github.com/abhinav-pola)! - Add video generation support via `provider.videoModel()` implementing the `Experimental_VideoModelV3` interface. Supports text-to-video and image-to-video generation with configurable aspect ratio, resolution, duration, seed, audio generation, and provider options passthrough.

## 2.7.0

### Minor Changes

- [#465](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/465) [`d32823e`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d32823ee71a6387b0e3022d5c7c9b59e77aa8510) Thanks [@robert-j-y](https://github.com/robert-j-y)! - feat: support Anthropic eager_input_streaming parameter via tool providerOptions

  Tools can now pass `eager_input_streaming: true` through `providerOptions.openrouter.eager_input_streaming` to enable Anthropic's fine-grained tool streaming, reducing latency for large tool outputs.

### Patch Changes

- [#477](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/477) [`918d564`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/918d564a999b5bab52bc414cb967cd989ebd8323) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: stop attaching accumulated reasoning_details to reasoning-delta events (#413)

  Previously, each reasoning-delta chunk carried a full snapshot of all
  accumulatedReasoningDetails in its providerMetadata. For N reasoning
  chunks, this caused O(N²) total payload size.

  reasoning-start and reasoning-delta events no longer carry providerMetadata.
  The full accumulated reasoning_details are still available on reasoning-end,
  tool-call, and finish events (unchanged).

- [#473](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/473) [`839f9b0`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/839f9b0d6dd774adb0e196eb78f4d5707f02b2ba) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: add defensive usage fallback in streaming flush handler (#419)

  When the standard usage object has undefined totals but openrouterUsage
  has valid token data, the flush handler now copies values from
  openrouterUsage as a fallback. This ensures usage.inputTokens.total and
  usage.outputTokens.total are populated even when providers deliver usage
  data in non-standard chunk formats.

- [#388](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/388) [`916c4c1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/916c4c1710318f5c09c3f8d3ad6ae9aad920c552) Thanks [@robert-j-y](https://github.com/robert-j-y)! - feat: add temperature and other common settings to model-level configuration

## 2.6.0

### Minor Changes

- [#475](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/475) [`5b8fa40`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/5b8fa406715a0607ac23f93472a382e32ae24c58) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add `openrouter.tools.webSearch()` provider-defined tool for server-side web search

  - New `src/tool/web-search.ts` — web search tool factory using `createProviderToolFactory`
  - Updated `OpenRouterProvider` interface with `tools.webSearch` property
  - Updated `getArgs()` to map `LanguageModelV3ProviderTool` to OpenRouter API server tool format (`openrouter:web_search`)
  - Supports optional args: `maxResults`, `searchPrompt`, `engine` ('auto' | 'native' | 'exa')

  Usage:

  ```ts
  import { createOpenRouter } from "@openrouter/ai-sdk-provider";
  import { generateText } from "ai";

  const openrouter = createOpenRouter();
  const result = await generateText({
    model: openrouter("openai/gpt-4o"),
    tools: {
      web_search: openrouter.tools.webSearch({ maxResults: 5 }),
    },
    prompt: "What are the latest news?",
  });
  ```

### Patch Changes

- [#472](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/472) [`44ba7ec`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/44ba7ecc288b4bf3045a5ecd96cbc871507ae0f3) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix non-deterministic JSON serialization of tool call arguments that broke prompt caching

  When the AI SDK deserializes and re-serializes tool call arguments across turns, the key insertion order may change. `JSON.stringify()` follows insertion order, so semantically identical objects could produce different strings, causing cache misses. This adds a recursive key-sorting utility (`deterministicStringify`) to ensure consistent serialization regardless of key order.

## 2.5.1

### Patch Changes

- [#468](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/468) [`aa7b8c6`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/aa7b8c60124db6ed763d4350400a08172b72381d) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix Gemini "Corrupted thought signature" error in multi-turn conversations (issue #418)

  Extend signature validation to also cover google-gemini-v1 format. Previously, only Anthropic-format reasoning entries were validated for signatures. Gemini extended thinking also uses signed thought tokens, and corrupted/missing signatures now get stripped before being sent back to the API.

## 2.5.0

### Minor Changes

- [#463](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/463) [`6ad5a9b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/6ad5a9bee62c3e494edc89aaf6f43c64874e919d) Thanks [@robert-j-y](https://github.com/robert-j-y)! - feat: include raw response body in doGenerate and add video URL support

  **Issue #432**: `doGenerate()` now includes the raw API response body in `response.body`, matching the behavior of other AI SDK providers (OpenAI, Anthropic). This gives access to OpenRouter-specific fields like `provider`, `cost_details`, `is_byok`, and `native_finish_reason`.

  **Issue #383**: Video files (`video/mp4`, `video/mpeg`, `video/mov`, `video/webm`) are now correctly converted to `video_url` content parts instead of being treated as generic files. This fixes "File is not a PDF" errors when sending videos to Gemini and other video-capable models.

## 2.4.3

### Patch Changes

- [#460](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/460) [`7fe7005`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7fe7005a5fd63fc39cf9acc5a3cf220cd5ea74fb) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: emit tool-input-end events in streaming tool call lifecycle

  Fixes three gaps in the tool call streaming event lifecycle:

  1. **Multi-chunk merge path**: When tool call arguments arrive across multiple SSE chunks, the `tool-input-end` event was missing before the `tool-call` event. Now emits the complete lifecycle: `tool-input-start → tool-input-delta(s) → tool-input-end → tool-call`.

  2. **Flush path**: When unsent tool calls are forwarded at stream end, the full `tool-input-start → tool-input-delta → tool-input-end` sequence was missing. Now checks `inputStarted` to emit either the full lifecycle (never streamed) or just `tool-input-end` (partially streamed).

  3. **Initial chunk arguments**: When the first chunk of a multi-chunk tool call includes partial arguments (e.g. `{"q`), those arguments were silently dropped instead of being emitted as a `tool-input-delta`. Now emits the initial arguments as a delta immediately after `tool-input-start`.

## 2.4.2

### Patch Changes

- [#456](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/456) [`cb7f6c1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/cb7f6c1a2f632917b56c133ce479716d02e93fc6) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix console.warn for signature stripping to respect `AI_SDK_LOG_WARNINGS=false`, preventing warnings from bleeding through TUI and worker threads. Also generate unique IDs for reasoning and text stream events to avoid downstream ID collisions.

- [#458](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/458) [`cea746a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/cea746a71ec1e5d41b3289a7eac75e47a436a468) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fixed duplicate reasoning blocks when signature-only reasoning_details arrive after text content has started. Late-arriving signatures are still accumulated for multi-turn roundtrip via the finish event's providerMetadata, but no longer start a new reasoning block.

## 2.4.1

### Patch Changes

- [#454](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/454) [`b4c3c8f`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b4c3c8f1794ec5f70b1118a952ed7451d412f53d) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Stop emitting `[REDACTED]` as visible reasoning text for encrypted reasoning details. Encrypted reasoning blobs are opaque data used for multi-turn conversation roundtripping and are already preserved in `providerMetadata.openrouter.reasoning_details`. Previously, the SDK created confusing `[REDACTED]` reasoning content parts for these details; they are now silently skipped while remaining fully available in provider metadata.

## 2.4.0

### Minor Changes

- [#425](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/425) [`495d4cb`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/495d4cb0b76d660de3f8f90440310608e9c8233e) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add `appName` and `appUrl` options to `createOpenRouter()` for setting app identification headers (`X-OpenRouter-Title` and `HTTP-Referer`) on every request. This provides a clean, developer-friendly alternative to manually setting headers.

### Patch Changes

- [#430](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/430) [`3b31872`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/3b31872b84431c82a8992d0df7c1bb499585ba15) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: infer tool-calls finishReason when tool calls present but finish_reason is unknown (#420)

  - When finishReason is 'other' (unknown/missing) but tool calls are present, infer 'tool-calls' so agentic loops continue correctly
  - Fixes both streaming (doStream) and non-streaming (doGenerate) paths

- [#416](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/416) [`fece5d0`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/fece5d0397a5fec1b0159735ea4c9149bb237ad0) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix mid-stream socket termination (TypeError: terminated) to emit structured error and finish events instead of throwing a raw TypeError

## 2.3.3

### Patch Changes

- [#445](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/445) [`16db454`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/16db454f904bb231dedcbe3b821d88443f03d7df) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: strip reasoning.text entries without valid signatures (#423/#439)

  When reasoning_details exist but reasoning.text entries lack a signature (lost during custom pruning, DB serialization, or model switching), Anthropic rejects with "Invalid signature in thinking block". This adds validation to filter out signatureless reasoning.text entries before sending to the API.

## 2.3.2

### Patch Changes

- [#446](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/446) [`b1ccc53`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b1ccc53512b797a5a9b3d638f9a1ce07cd6e30bf) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix multimodal tool results being flattened to strings

  When a tool returns `output.type = "content"` with structured multimodal parts (text + images), those parts were being JSON.stringified instead of preserved as structured content parts. This prevented models from using vision on images in tool results.

  Changes:

  - `getToolResultContent()` now maps each content part to the appropriate OpenRouter format (text, image_url, file) instead of stringifying
  - `ChatCompletionToolMessageParam.content` type updated to accept `string | Array<ChatCompletionContentPart>`

  Fixes #181

## 2.3.1

### Patch Changes

- [#442](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/442) [`a921eb7`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/a921eb78ecc99f5d7ee9dc0ddebd5cbf0a1f5149) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: strip reasoning text when reasoning_details are missing to prevent "Invalid signature in thinking block" errors (#423)

## 2.3.0

### Minor Changes

- [#431](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/431) [`f488f97`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f488f9756859b85c89970f069c03531f4ecda174) Thanks [@robert-j-y](https://github.com/robert-j-y)! - feat: add explicit cache_control support for Anthropic automatic prompt caching (#424)

  - Added `cache_control` field to `OpenRouterChatSettings` for typed, discoverable configuration
  - Supports both `cache_control` (snake_case) and `cacheControl` (camelCase) in `providerOptions.openrouter`
  - Enables Anthropic automatic caching via top-level request body directive

## 2.2.5

### Patch Changes

- [#428](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/428) [`6e2ff61`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/6e2ff61c4d2441ff9bfe1a96350417dfe4f225a0) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Surface detailed error information from provider metadata in error messages

  When OpenRouter returns an error, the top-level `error.message` is often generic (e.g. "Provider returned error"). The actual error details from the upstream provider are in `error.metadata.raw` but were not being surfaced to users.

  Now `extractErrorMessage` recursively extracts meaningful error messages from `metadata.raw` (which can be a string, JSON string, or nested object) and includes the provider name when available. For example, instead of just "Provider returned error", users will now see "[Anthropic] Your credit balance is too low".

## 2.2.4

### Patch Changes

- [#427](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/427) [`34b1c27`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/34b1c275b9c474659deb2ad8d3e3c8800b0524c3) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: preserve thinking block signature in streaming reasoning deltas

  Fixed two bugs causing Anthropic thinking block signatures to be lost during streaming:

  1. Signature-only deltas (containing a signature but no text) were silently dropped by the `if (detail.text)` guard in the reasoning delta handler. These deltas are now emitted with an empty string text, ensuring the signature propagates to downstream consumers.

  2. Per-delta `providerMetadata.reasoning_details` only contained the current chunk's details instead of an accumulated snapshot. This meant the signature (which arrives in a later delta) was never visible in earlier deltas' metadata. Now each reasoning delta carries a snapshot of all accumulated reasoning details.

  These fixes prevent "Invalid signature in thinking block" errors in multi-turn conversations with Anthropic models.

## 2.2.3

### Patch Changes

- [#409](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/409) [`7b21d68`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/7b21d684c11847a7e5dd3fb89bff3374169cc4c6) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Compute missing token usage detail fields from available API data

  Previously, `inputTokens.noCache`, `outputTokens.text`, and `inputTokens.cacheWrite` were always `undefined`, even when the data to compute them was available in the API response. This caused downstream dashboards and analytics to receive misleading values.

  Now the provider computes these fields:

  - `inputTokens.noCache` = `total - cacheRead` (non-cached input tokens)
  - `outputTokens.text` = `total - reasoning` (text output tokens)
  - `inputTokens.cacheWrite` = passthrough from `cache_write_tokens` when available

  This applies to all code paths: chat `doGenerate`, chat `doStream`, completion `doGenerate`, and completion `doStream`.

## 2.2.2

### Patch Changes

- [#405](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/405) [`f7139f1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f7139f180803e24858a12559b3389cd16c64c40e) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Support `files` parameter in image generation for image editing and image-to-image use cases

## 2.2.1

### Patch Changes

- [#403](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/403) [`e3908c6`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/e3908c65484a110e6ff6be7fe5669ec68269c1e3) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add support for `auto-router` plugin to configure allowed models when using `openrouter/auto`

## 2.2.0

### Minor Changes

- [#399](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/399) [`ad0c2e1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/ad0c2e11ab31fe91e2d1e9ff2f218572f57706be) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix system message cache control to use block-level format

  When cache control is specified on a system message via `providerOptions`, the content is now converted to array format with `cache_control` on the text block, matching the existing behavior for user messages. This ensures consistent Anthropic prompt caching behavior across all message types.

  Before (message-level cache_control):

  ```json
  {
    "role": "system",
    "content": "...",
    "cache_control": { "type": "ephemeral" }
  }
  ```

  After (block-level cache_control):

  ```json
  {
    "role": "system",
    "content": [
      {
        "type": "text",
        "text": "...",
        "cache_control": { "type": "ephemeral" }
      }
    ]
  }
  ```

  Fixes #389

## 2.1.3

### Patch Changes

- [#398](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/398) [`50c932c`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/50c932c48d0c4b238a9454e2ba95618495b61810) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add support for reasoning effort values 'xhigh', 'minimal', and 'none' in the reasoning configuration type. Previously only 'high', 'medium', and 'low' were accepted.

## 2.1.2

### Patch Changes

- [#395](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/395) [`23f02f1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/23f02f1b7d87cbe9a1fa99d34dcc261ae989c154) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: include accumulated reasoning_details with signature in reasoning-end stream event

  When streaming a text-only response (no tool calls) with reasoning enabled, the reasoning-end event now includes the accumulated reasoning_details (with signature) in providerMetadata. This fixes multi-turn conversation failures with Anthropic models where the signature was lost, causing "Invalid signature in thinking block" errors on subsequent turns.

## 2.1.1

### Patch Changes

- [#365](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/365) [`363e232`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/363e232615e3a6430c547a90f45f12b567331911) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: deduplicate reasoning_details across multi-turn conversations to prevent duplicate ID errors

## 2.1.0

### Minor Changes

- [#366](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/366) [`f2b78f5`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f2b78f54f395cd1bce5be9ff3690a8752b991b49) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add imageModel() method to OpenRouter provider for image generation support

  This adds the `imageModel()` method to the OpenRouter provider, enabling image generation through the AI SDK's `generateImage()` function. The implementation uses OpenRouter's chat completions endpoint with `modalities: ['image', 'text']` to generate images.

  Features:

  - Implements `ImageModelV3` interface from AI SDK
  - Supports `aspectRatio` parameter via `image_config`
  - Supports `seed` parameter for reproducible generation
  - Supports provider routing settings (order, allow_fallbacks, etc.)
  - Returns appropriate warnings for unsupported features (n > 1, size)
  - Throws `UnsupportedFunctionalityError` for image editing (files/mask parameters)

  Usage:

  ```typescript
  import { createOpenRouter } from "@openrouter/ai-sdk-provider";
  import { generateImage } from "ai";

  const openrouter = createOpenRouter();
  const { image } = await generateImage({
    model: openrouter.imageModel("google/gemini-2.5-flash-image"),
    prompt: "A cat wearing a hat",
    aspectRatio: "16:9",
  });
  ```

- [#361](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/361) [`da10f19`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/da10f190cca86fb8c0942033e1af32d1520760db) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add support for the Response Healing plugin

  The Response Healing plugin automatically validates and repairs malformed JSON responses from AI models. Enable it by adding `{ id: 'response-healing' }` to the plugins array when using structured outputs with `generateObject`.

  ```typescript
  const model = openrouter("openai/gpt-4o", {
    plugins: [{ id: "response-healing" }],
  });

  const { object } = await generateObject({
    model,
    schema: z.object({ name: z.string(), age: z.number() }),
    prompt: "Generate a person.",
  });
  ```

  Note: Response Healing only works with non-streaming requests.

- [#360](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/360) [`b129d36`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/b129d36987e4a635f86f28bead4259f79dc265d3) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Add includeRawChunks support for streaming

  When `includeRawChunks: true` is passed to streaming calls, the provider now emits `{ type: 'raw', rawValue: <parsed chunk> }` stream parts for each SSE event, giving consumers access to the raw provider chunks alongside the processed AI SDK stream parts.

  This feature is available for both chat and completion models.

- [#357](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/357) [`f24fac7`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f24fac78fb99341698a5f7a5d44484c61644321c) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Remove dependency on @openrouter/sdk

  This change removes the external dependency on `@openrouter/sdk` by inlining the necessary type definitions locally. The types are now defined in `src/types/openrouter-api-types.ts`.

  This reduces the package's dependency footprint and eliminates potential version conflicts with the SDK.

### Patch Changes

- [#359](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/359) [`85d6633`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/85d6633058f8853d66b6a658c33604af1e9c0233) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix undefined cost field in providerMetadata causing AI SDK validation failures

- [#362](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/362) [`bd8794a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/bd8794a86707ae16eb97c16a01b169e00b524b3c) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: respect user-specified User-Agent headers without modification

  Previously, when users provided a custom `User-Agent` header via `createOpenRouter({ headers: { 'User-Agent': 'my-app/1.0' } })`, the SDK would append its identifier to the header, resulting in `my-app/1.0, ai-sdk/openrouter/x.x.x`. This was unexpected behavior.

  Now, user-specified `User-Agent` headers are used verbatim without modification. The SDK identifier is only added as the default when no `User-Agent` header is provided.

  This also fixes a case-sensitivity bug where `User-Agent` (capitalized) was not recognized as the same header as `user-agent` (lowercase), causing duplicate headers to be sent.

  Fixes #300

- [#363](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/363) [`f2d5034`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f2d5034ef85cc5ef5b16283de5ee45fe8bfeaf64) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Populate usage.raw with OpenRouter raw usage accounting object in finish step

- [#364](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/364) [`c6ae94d`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/c6ae94db7b2832fe1bcc6b1722ca7dca9855bc21) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix missing web search citations by making url_citation schema fields optional

## 2.0.4

### Patch Changes

- [#352](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/352) [`d76d566`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d76d566da54c4ac3133c5abc045297fd4da2f11d) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: handle tool calls with missing arguments field (#287)

  Made the arguments field optional in the tool_calls schema and default to '{}' (empty JSON object) when missing. This handles cases where upstream providers may omit the arguments field for tools with no parameters.

## 2.0.3

### Patch Changes

- [#351](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/351) [`ac75d1f`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/ac75d1ff825379b918d37ca09a107446fd52cf4c) Thanks [@robert-j-y](https://github.com/robert-j-y)! - fix: only apply message-level cache_control to last text part (#341)

  When message-level cache_control is set on a user message with multiple parts, it now only applies to the last text part. Non-text parts (images, audio, files) no longer inherit message-level cache_control. Part-specific cache_control still takes precedence and works on all part types.

## 2.0.2

### Patch Changes

- [#344](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/344) [`8228294`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/822829423def7a801b8e4e630370ada4386dc89f) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix parallel tool calls with Claude models when thinking/reasoning is enabled. Previously, reasoning_details were duplicated across all parallel tool calls, causing Anthropic to reject continuation requests.

## 2.0.1

### Patch Changes

- [#337](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/337) [`09f85dc`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/09f85dccd2db2d81de8dd0f9b0b944a5b01a6d8d) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Fix ai peer dependency from exact version 6.0.3 to ^6.0.0

## 2.0.0

### Major Changes

- [#307](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/307) [`6fd68db`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/6fd68dba222d12a555c08c644e27e18949331dbb) Thanks [@pablof7z](https://github.com/pablof7z)! - Add AI SDK v6 support with LanguageModelV3 and EmbeddingModelV3 interfaces

### Minor Changes

- [#324](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/324) [`d055b96`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/d055b963a16e95beabecb5f880b4b0ec7b0b83c1) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Update zod peerDependency from "^3.24.1 || ^v4" to "^3.25.0 || ^4.0.0". This fixes TypeScript errors ("Cannot find module 'zod/v3'") that occur when users have Zod < 3.25.0 installed, as the subpath exports (zod/v3, zod/v4) were only added in Zod 3.25.0.

### Patch Changes

- [#326](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/326) [`9f7a125`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9f7a1259e2fd69e670ebb2a14bdcff5d064ad3d5) Thanks [@robert-j-y](https://github.com/robert-j-y)! - Make file content part fields optional and add file_id support. The `filename` and `file_data` fields in `ChatCompletionContentPartFile` are now optional, and a new `file_id` field has been added for OpenAI file uploads support.

## 1.5.4

### Patch Changes

- [#301](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/301) [`3c0ba4c`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/3c0ba4cfdd70aa3a449604e58f1241c88205974f) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Remove TOON encoding/decoding helper functions

  BREAKING CHANGE: Removes @toon-format/toon dependency and related exports (encodeToon, decodeToon, ToonEncodeOptions, ToonDecodeOptions, JsonValue). Users who were using these helpers should import directly from @toon-format/toon instead.

## 1.5.3

### Patch Changes

- [#294](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/294) [`83c6b41`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/83c6b41a0bd9d965ad66117527f2dbf44c3130ec) Thanks [@subtleGradient](https://github.com/subtleGradient)! - File annotations from FileParserPlugin are now available in streaming responses.
  If you use `streamText()` with PDFs or other files, you can now access parsed file content via `providerMetadata.openrouter.annotations` in the finish event.
  This was already available for non-streaming responses.

## 1.5.2

### Patch Changes

- [#288](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/288) [`0caf9f1`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/0caf9f174a280598aadce27835605e0b6108e2d3) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Fix Gemini 3 tool-call conversations stopping prematurely when thoughtSignature (encrypted reasoning) is present. Override finishReason from 'stop' to 'tool-calls' when tool calls and encrypted reasoning are detected.

## 1.5.1

### Patch Changes

- [#295](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/295) [`2fbe4e5`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/2fbe4e58e3798790fda99dbde67bc9b3f5e222d0) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Patch transitive security vulnerabilities in glob and js-yaml dev dependencies

## 1.5.0

### Minor Changes

- [#276](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/276) [`eb7d3a2`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/eb7d3a237dadbb09b279fe65cc3c25030d441bc8) Thanks [@jamespsterling](https://github.com/jamespsterling)! - Add TOON encoding/decoding helper functions for token-efficient data serialization

### Patch Changes

- [#291](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/291) [`5f4a9b9`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/5f4a9b993b8d17cb8c23e890269c785cf5396e29) Thanks [@mstykow](https://github.com/mstykow)! - expand supported audio formats

## 1.4.1

### Patch Changes

- [#279](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/279) [`922dc10`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/922dc1082c13b7c810f5adb2c7606868fa0cab84) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Add first-class embedding model support via OpenRouterEmbeddingModel -- Thanks @Loule95450 !

- [#281](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/281) [`4294d67`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/4294d670486d6cf907de6a0cd79ed5866a189b37) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Add `engine` option to `web_search_options` for specifying search engine

  Users can now specify which search engine to use for web search via `web_search_options.engine`:

  - `"native"`: Use provider's built-in web search
  - `"exa"`: Use Exa's search API
  - `undefined`: Native if supported, otherwise Exa

  Thanks to @xdagiz for identifying this missing option in #182.

- [#280](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/280) [`f0d3bc9`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f0d3bc9b856889ae34fe0bfc54459d029004ebda) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Fix responseFormat and tools working together

  Previously, when both `responseFormat` (with a JSON schema) and `tools` were provided to `doGenerate` or `doStream`, the tools would be silently ignored due to an early return in the `getArgs` method. Now both options work correctly together.

  Thanks to @soksx for identifying and proposing the fix in #175.

- [#170](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/170) [`261d44a`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/261d44acca299f502f96ee616d654208c53f54a3) Thanks [@louisgv](https://github.com/louisgv)! - Add api_keys parameter for provider-specific API key injection via X-OpenRouter-API-Keys header

## 1.4.0

### Minor Changes

- [#272](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/272) [`4c7176e`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/4c7176e92bd864657aef40a6d666a62ba9ccb603) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Add support for FileParser annotations to enable "Skip Parsing Costs" feature

  - Annotations from file parsing are now exposed via `providerMetadata.openrouter.annotations`
  - Pass annotations back via `providerOptions.openrouter.annotations` to skip re-parsing costs
  - See https://openrouter.ai/docs/guides/overview/multimodal/pdfs#skip-parsing-costs

### Patch Changes

- [#274](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/274) [`4b7814b`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/4b7814b33edec022c3fe202ceef5315c0b160246) Thanks [@yogasanas](https://github.com/yogasanas)! - Add supportsImageUrls property to indicate image URL support for all models

## 1.3.0

### Minor Changes

- [#263](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/263) [`ed2bec5`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/ed2bec549c117375ec2d25f3df370cf23b082df8) Thanks [@talos](https://github.com/talos)! - Add support for debug flag to echo upstream request body

  - Added `debug` option to `OpenRouterChatSettings` with `echo_upstream_body` boolean
  - The debug flag is passed through to the OpenRouter API in both streaming and non-streaming requests
  - Debug mode only works with streaming requests and returns the upstream request body (with sensitive data redacted) as the first chunk
  - Updated README with usage documentation

### Patch Changes

- [#266](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/266) [`c3f6381`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/c3f63818b6a432a8fd86cafcf21669d8be18ef71) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Fix token details in providerMetadata to only be included when present in API response. Previously, `promptTokensDetails` and `completionTokensDetails` were always included with default values of 0, which could be misleading. Now they are only included when the API actually returns these details, matching the behavior of `costDetails`.

- [#268](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/268) [`6ac3814`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/6ac38143fba8ae64895c4136662ab751bf54bcea) Thanks [@jamespsterling](https://github.com/jamespsterling)! - Add reasoning_details accumulation and providerMetadata support for multi-turn conversations

  - Accumulate reasoning_details from reasoning parts when converting messages
  - Include reasoning_details in providerMetadata for reasoning delta chunks during streaming
  - Enables users to accumulate reasoning_details across multi-turn conversations

- [#246](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/246) [`78d20ef`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/78d20ef3f87df20cf5ce7807d7a29aff40ebcc80) Thanks [@abromberg](https://github.com/abromberg)! - build was failing due to mismatch with @openrouter/sdk types. simply renamed models.Sort to models.ProviderSort and it now builds

- [#260](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/260) [`c38eade`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/c38eade5fa31435731df20a49ec1b28866102e25) Thanks [@AviVahl](https://github.com/AviVahl)! - adjust sort type to latest @openrouter/sdk

- [#267](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/267) [`89ae694`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/89ae6946ecf8180ec9fdac6c965439ab4519375d) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Adds support for OpenRouter's BYOK usage accounting. If you have a provider's own API key in your OpenRouter account, cost details are now accessible via usage.costDetails.upstreamInferenceCost -- Thanks @abromberg!

## 1.2.8

### Patch Changes

- [#258](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/258) [`a4ac615`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/a4ac615206276b5c71f1d115dd296fa5408bb149) Thanks [@louisgv](https://github.com/louisgv)! - Fix reasoning details passing backup to include signature for Text part

## 1.2.7

### Patch Changes

- [#255](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/255) [`f48fa96`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f48fa963428f20c82f6cceb805a084242b7cbe70) Thanks [@subtleGradient](https://github.com/subtleGradient)! - support for audio input with input_audio format (#241) Thanks @Karavil!

## 1.2.6

### Patch Changes

- [#251](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/251) [`c8c639d`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/c8c639d523e38bb20300d127f23cfa2419692e37) Thanks [@subtleGradient](https://github.com/subtleGradient)! - fix: make text field optional in file annotation content schema

  When processing PDFs with the file-parser plugin using Mistral OCR, image elements in the response were failing validation. The schema required a `text` field on all content elements, but image elements (`type: "image_url"`) only have `image_url` data—no text. This made it impossible to process PDFs containing images.

  Thanks @smorimoto for the fix! (#235)

## 1.2.4

### Patch Changes

- [#242](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/242) [`55ac920`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/55ac920ffa386418cdbe9731e5879b2c31259787) Thanks [@subtleGradient](https://github.com/subtleGradient)! - reasoning_details preservation for Gemini 3 multi-turn conversations. Thanks @mattapperson!

## 1.2.3

### Patch Changes

- [#232](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/232) [`2b49df4`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/2b49df448550e393312f129bcfbf260d429e17c7) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Relax zod schemas with passthrough to allow unexpected API fields

  Add `.passthrough()` to all zod object schemas to prevent validation failures when the API returns extra fields not in our schema definitions. This ensures forward compatibility with API changes and prevents breaking when new fields are added to responses.

## 1.2.2

### Patch Changes

- [#219](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/219) [`8cb1d2d`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/8cb1d2d61ed9b01aa0a1cad630483a3d2792e907) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Replace generic `Error` instances with proper AI SDK error types for improved error handling consistency and debugging.

  **Error Type Changes:**

  - Use `APICallError` for HTTP 200 responses with error payloads (includes url, requestBody, statusCode, headers, and error data)
  - Use `NoContentGeneratedError` when API returns no choices (with custom context messages)
  - Use `InvalidResponseDataError` for malformed streaming responses and missing tool calls (with structured data)
  - Use `InvalidArgumentError` for invalid function arguments (with argument name and serialized value)

  **Benefits:**

  - Aligns with AI SDK ecosystem error handling patterns
  - Provides structured error data instead of just string messages
  - Enables better error handling and debugging for consumers
  - Preserves all original error context while adding additional debugging information

- [#223](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/223) [`9935792`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/9935792f4377a1e461a8b99c71934c3049a47f31) Thanks [@HashimMufti](https://github.com/HashimMufti)! - fix: support file annotation type for file uploads

## 1.2.1

### Patch Changes

- [#214](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/214) [`f29f61f`](https://github.com/OpenRouterTeam/ai-sdk-provider/commit/f29f61f298294e7b44fdbc160870e13e6b411117) Thanks [@subtleGradient](https://github.com/subtleGradient)! - Add changeset support for automated release management. This replaces the manual version bump and GitHub Release process with an automated workflow that creates version PRs and publishes to npm when merged.
