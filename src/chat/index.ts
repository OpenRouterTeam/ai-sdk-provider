import type {
  JSONObject,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4FinishReason,
  LanguageModelV4ProviderTool,
  LanguageModelV4ResponseMetadata,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
  SharedV4Headers,
  SharedV4Warning,
} from '@ai-sdk/provider';
import type { ParseResult } from '@ai-sdk/provider-utils';
import type { z } from 'zod/v4';
import type { ReasoningDetailUnion } from '@/src/schemas/reasoning-details';
import type { OpenRouterUsageAccounting } from '@/src/types/index';
import type { FileAnnotation } from '../schemas/provider-metadata';
import type {
  OpenRouterChatModelId,
  OpenRouterChatSettings,
} from '../types/openrouter-chat-settings';
import type { SerializedOpenRouterModel } from '../utils/workflow-serde';

import {
  APICallError,
  InvalidResponseDataError,
  NoContentGeneratedError,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  createEventSourceResponseHandler,
  createJsonResponseHandler,
  generateId,
  isParsableJson,
  postJsonToApi,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { ReasoningDetailType } from '@/src/schemas/reasoning-details';
import {
  extractErrorMessage,
  openrouterFailedResponseHandler,
} from '../schemas/error-response';
import { OpenRouterProviderMetadataSchema } from '../schemas/provider-metadata';
import { computeTokenUsage, emptyUsage } from '../utils/compute-token-usage';
import {
  createFinishReason,
  mapOpenRouterFinishReason,
} from '../utils/map-finish-reason';
import { mergeProviderRouting } from '../utils/merge-provider-routing';
import { resolveReasoning } from '../utils/resolve-reasoning';
import { withStreamErrorHandling } from '../utils/with-stream-error-handling';
import {
  restoreOpenRouterConfig,
  serializeOpenRouterModel,
} from '../utils/workflow-serde';
import {
  convertToOpenRouterChatMessages,
  getCacheControl,
} from './convert-to-openrouter-chat-messages';
import { getBase64FromDataUrl, getMediaType } from './file-url-utils';
import { getChatCompletionToolChoice } from './get-tool-choice';
import {
  OpenRouterNonStreamChatCompletionResponseSchema,
  OpenRouterStreamChatCompletionChunkSchema,
} from './schemas';

type OpenRouterChatConfig = {
  provider: string;
  compatibility: 'strict' | 'compatible';
  headers: () => Record<string, string | undefined>;
  url: (options: { modelId: string; path: string }) => string;
  fetch?: typeof fetch;
  extraBody?: Record<string, unknown>;
};

export class OpenRouterChatLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly provider = 'openrouter';
  readonly defaultObjectGenerationMode = 'tool' as const;

  readonly modelId: OpenRouterChatModelId;
  readonly supportsImageUrls = true;
  readonly supportedUrls: Record<string, RegExp[]> = {
    'image/*': [
      /^data:image\/[a-zA-Z]+;base64,/,
      /^https?:\/\/.+\.(jpg|jpeg|png|gif|webp)(?:[?#].*)?$/i,
    ],
    // 'text/*': [/^data:text\//, /^https?:\/\/.+$/],
    'application/*': [/^data:application\//, /^https?:\/\/.+$/],
  };
  readonly settings: OpenRouterChatSettings;

  private readonly config: OpenRouterChatConfig;

  /**
   * Workflow serde hooks for `@ai-sdk/workflow` durable step boundaries.
   * See `serializeOpenRouterModel` for what is (and is not) persisted.
   */
  static [WORKFLOW_SERIALIZE](
    model: OpenRouterChatLanguageModel,
  ): SerializedOpenRouterModel<OpenRouterChatModelId, OpenRouterChatSettings> {
    const { modelId, settings, config } = model;
    return serializeOpenRouterModel({ modelId, settings, config });
  }

  static [WORKFLOW_DESERIALIZE](
    data: SerializedOpenRouterModel<
      OpenRouterChatModelId,
      OpenRouterChatSettings
    >,
  ) {
    const config = restoreOpenRouterConfig(data.config);
    return new OpenRouterChatLanguageModel(data.modelId, data.settings, config);
  }

  constructor(
    modelId: OpenRouterChatModelId,
    settings: OpenRouterChatSettings,
    config: OpenRouterChatConfig,
  ) {
    this.modelId = modelId;
    this.settings = settings;
    this.config = config;
  }

  /**
   * Shallow merges provider routing preferences instead of replacing them,
   * keeping the same precedence as the rest of the body (later wins):
   * settings.provider < config.extraBody.provider <
   * settings.extraBody.provider < providerOptions.openrouter.provider.
   * A call-time `provider: null` clears routing entirely.
   */
  private getMergedProvider(
    runtimeProvider: unknown,
  ): Record<string, unknown> | undefined {
    return mergeProviderRouting(
      [
        this.settings.provider,
        this.config.extraBody?.provider,
        this.settings.extraBody?.provider,
      ],
      runtimeProvider,
    );
  }

  private getArgs({
    prompt,
    maxOutputTokens,
    temperature,
    topP,
    frequencyPenalty,
    presencePenalty,
    seed,
    stopSequences,
    responseFormat,
    topK,
    tools,
    toolChoice,
    reasoning,
    providerOptions,
  }: LanguageModelV4CallOptions) {
    const baseArgs = {
      // model id:
      model: this.modelId,
      models: this.settings.models,

      // model specific settings:
      logit_bias: this.settings.logitBias,
      logprobs:
        this.settings.logprobs === true ||
        typeof this.settings.logprobs === 'number'
          ? true
          : undefined,
      top_logprobs:
        typeof this.settings.logprobs === 'number'
          ? this.settings.logprobs
          : typeof this.settings.logprobs === 'boolean'
            ? this.settings.logprobs
              ? 0
              : undefined
            : undefined,
      user: this.settings.user,
      parallel_tool_calls: this.settings.parallelToolCalls,

      // standardized settings (call-level options override model-level settings):
      max_tokens: maxOutputTokens ?? this.settings.maxTokens,
      temperature: temperature ?? this.settings.temperature,
      top_p: topP ?? this.settings.topP,
      frequency_penalty: frequencyPenalty ?? this.settings.frequencyPenalty,
      presence_penalty: presencePenalty ?? this.settings.presencePenalty,
      seed,

      stop: stopSequences,
      response_format:
        responseFormat?.type === 'json'
          ? responseFormat.schema != null
            ? {
                type: 'json_schema',
                json_schema: {
                  schema: responseFormat.schema,
                  strict: this.settings.structuredOutputs?.strict ?? true,
                  name: responseFormat.name ?? 'response',
                  ...(responseFormat.description && {
                    description: responseFormat.description,
                  }),
                },
              }
            : { type: 'json_object' }
          : undefined,
      top_k: topK ?? this.settings.topK,

      // messages:
      messages: convertToOpenRouterChatMessages(prompt),

      // OpenRouter specific settings:
      include_reasoning: this.settings.includeReasoning,
      reasoning: resolveReasoning({
        reasoning,
        settingsReasoning: this.settings.reasoning,
        providerOptions,
      }),
      usage: this.settings.usage,

      // Web search settings:
      plugins: this.settings.plugins,
      web_search_options: this.settings.web_search_options,
      // Provider routing settings:
      provider: this.settings.provider,
      // Debug settings:
      debug: this.settings.debug,

      // Anthropic automatic caching:
      cache_control: this.settings.cache_control,

      // extra body:
      ...this.config.extraBody,
      ...this.settings.extraBody,
    };

    if (tools && tools.length > 0) {
      const mappedTools: Array<Record<string, unknown>> = [];

      for (const tool of tools) {
        if (tool.type === 'function') {
          const openrouterOptions = tool.providerOptions?.openrouter as
            | Record<string, unknown>
            | undefined;
          const eagerInputStreaming = openrouterOptions?.eager_input_streaming;
          const cacheControl = getCacheControl(tool.providerOptions);

          mappedTools.push({
            type: 'function' as const,
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
              ...(tool.strict != null && { strict: tool.strict }),
            },
            ...(eagerInputStreaming != null && {
              eager_input_streaming: eagerInputStreaming,
            }),
            ...(cacheControl != null && { cache_control: cacheControl }),
          });
        } else if (tool.type === 'provider') {
          mappedTools.push(mapProviderTool(tool));
        }
      }

      return {
        ...baseArgs,
        tools: mappedTools,
        tool_choice: toolChoice
          ? getChatCompletionToolChoice(toolChoice)
          : undefined,
      };
    }

    return baseArgs;
  }

  async doGenerate(options: LanguageModelV4CallOptions): Promise<{
    content: Array<LanguageModelV4Content>;
    finishReason: LanguageModelV4FinishReason;
    usage: LanguageModelV4Usage;
    warnings: Array<SharedV4Warning>;
    providerMetadata?: {
      openrouter: {
        provider: string;
        reasoning_details?: ReasoningDetailUnion[];
        usage: OpenRouterUsageAccounting;
      };
    };
    request?: { body?: unknown };
    response?: LanguageModelV4ResponseMetadata & {
      headers?: SharedV4Headers;
      body?: unknown;
    };
  }> {
    const providerOptions = options.providerOptions || {};
    const openrouterOptions = providerOptions.openrouter || {};

    // Extract cacheControl (camelCase) and normalize to cache_control (snake_case)
    const {
      cacheControl,
      provider: runtimeProvider,
      ...restOpenrouterOptions
    } = openrouterOptions as Record<string, unknown>;

    const providerRouting = this.getMergedProvider(runtimeProvider);

    const args = {
      ...this.getArgs(options),
      ...restOpenrouterOptions,
      // Support both cacheControl (camelCase) and cache_control (snake_case)
      // from providerOptions, in addition to settings.cache_control
      ...(cacheControl != null && !('cache_control' in restOpenrouterOptions)
        ? { cache_control: cacheControl }
        : {}),
      // Always set so non-object `provider` values from getArgs never leak;
      // `undefined` is dropped from the JSON body.
      provider: providerRouting,
    };

    const {
      value: responseValue,
      rawValue: rawResponse,
      responseHeaders,
    } = await postJsonToApi({
      url: this.config.url({
        path: '/chat/completions',
        modelId: this.modelId,
      }),
      headers: combineHeaders(this.config.headers(), options.headers),
      body: args,
      failedResponseHandler: openrouterFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        OpenRouterNonStreamChatCompletionResponseSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    // Check if response is an error (HTTP 200 with error payload)
    if ('error' in responseValue) {
      const errorData = responseValue.error as {
        message: string;
        code?: string;
      };
      throw new APICallError({
        message: errorData.message,
        url: this.config.url({
          path: '/chat/completions',
          modelId: this.modelId,
        }),
        requestBodyValues: args,
        statusCode: 200,
        responseHeaders,
        data: errorData,
      });
    }

    // Now TypeScript knows this is the success response
    const response = responseValue;

    const choice = response.choices[0];

    if (!choice) {
      throw new NoContentGeneratedError({
        message: 'No choice in response',
      });
    }

    // A provider failure after generation started arrives as HTTP 200 with
    // the error on the choice, next to whatever output was produced.
    if (choice.error != null) {
      throw new APICallError({
        message: extractErrorMessage({ error: choice.error }),
        url: this.config.url({
          path: '/chat/completions',
          modelId: this.modelId,
        }),
        requestBodyValues: args,
        statusCode: 200,
        responseHeaders,
        responseBody: JSON.stringify(rawResponse),
        data: choice.error,
      });
    }

    const usageInfo: LanguageModelV4Usage = response.usage
      ? computeTokenUsage(response.usage)
      : emptyUsage();

    const reasoningDetails = choice.message.reasoning_details ?? [];

    const reasoning: Array<LanguageModelV4Content> =
      reasoningDetails.length > 0
        ? (reasoningDetails
            .map((detail) => {
              switch (detail.type) {
                case ReasoningDetailType.Text: {
                  if (detail.text) {
                    return {
                      type: 'reasoning' as const,
                      text: detail.text,
                      providerMetadata: {
                        openrouter: {
                          reasoning_details: [detail],
                        },
                      },
                    };
                  }
                  break;
                }
                case ReasoningDetailType.Summary: {
                  if (detail.summary) {
                    return {
                      type: 'reasoning' as const,
                      text: detail.summary,
                      providerMetadata: {
                        openrouter: {
                          reasoning_details: [detail],
                        },
                      },
                    };
                  }
                  break;
                }
                case ReasoningDetailType.Encrypted: {
                  // Encrypted reasoning is an opaque blob for multi-turn
                  // roundtripping. It produces no reasoning part of its own;
                  // the full reasoning_details are attached below.
                  break;
                }
                default: {
                  detail satisfies never;
                }
              }
              return null;
            })
            .filter((p) => p !== null) as Array<LanguageModelV4Content>)
        : choice.message.reasoning
          ? [
              {
                type: 'reasoning' as const,
                text: choice.message.reasoning,
              },
            ]
          : [];

    // Carry the full reasoning_details on the first reasoning part, as the
    // stream does on reasoning-end, so details without visible text (e.g.
    // reasoning.encrypted) are replayed on the next turn. Without a visible
    // reasoning part or a tool call to carry them, add an empty reasoning part
    // (as @ai-sdk/openai does for encrypted-only reasoning).
    if (reasoningDetails.length > 0) {
      const reasoningDetailsMetadata = {
        openrouter: { reasoning_details: reasoningDetails },
      };
      const firstReasoning = reasoning[0];
      if (firstReasoning?.type === 'reasoning') {
        firstReasoning.providerMetadata = reasoningDetailsMetadata;
      } else if (!choice.message.tool_calls?.length) {
        reasoning.push({
          type: 'reasoning',
          text: '',
          providerMetadata: reasoningDetailsMetadata,
        });
      }
    }

    const content: Array<LanguageModelV4Content> = [];

    // Add reasoning content first
    content.push(...reasoning);

    if (choice.message.content) {
      content.push({
        type: 'text' as const,
        text: choice.message.content,
      });
    }

    if (choice.message.tool_calls) {
      // Only attach reasoning_details to the first tool call to avoid
      // duplicating thinking blocks for parallel tool calls (Claude)
      let reasoningDetailsAttachedToToolCall = false;

      // Track seen tool call IDs to ensure uniqueness. Some providers
      // return empty, null, or duplicate IDs for parallel tool calls.
      const seenToolCallIds = new Set<string>();

      for (const toolCall of choice.message.tool_calls) {
        let toolCallId = toolCall.id;

        if (!toolCallId || seenToolCallIds.has(toolCallId)) {
          toolCallId = generateId();
        }

        seenToolCallIds.add(toolCallId);

        content.push({
          type: 'tool-call' as const,
          toolCallId,
          toolName: toolCall.function.name,
          input: toolCall.function.arguments ?? '{}',
          providerMetadata: !reasoningDetailsAttachedToToolCall
            ? {
                openrouter: {
                  reasoning_details: reasoningDetails,
                },
              }
            : undefined,
        });
        reasoningDetailsAttachedToToolCall = true;
      }
    }

    if (choice.message.images) {
      for (const image of choice.message.images) {
        content.push({
          type: 'file' as const,
          mediaType: getMediaType(image.image_url.url, 'image/jpeg'),
          data: {
            type: 'data' as const,
            data: getBase64FromDataUrl(image.image_url.url),
          },
        });
      }
    }

    if (choice.message.annotations) {
      for (const annotation of choice.message.annotations) {
        if (annotation.type === 'url_citation') {
          content.push({
            type: 'source' as const,
            sourceType: 'url' as const,
            id: annotation.url_citation.url,
            url: annotation.url_citation.url,
            title: annotation.url_citation.title ?? '',
            providerMetadata: {
              openrouter: {
                content: annotation.url_citation.content ?? '',
                startIndex: annotation.url_citation.start_index ?? 0,
                endIndex: annotation.url_citation.end_index ?? 0,
              },
            },
          });
        }
      }
    }

    // Extract file annotations to expose in providerMetadata
    const fileAnnotations = choice.message.annotations?.filter(
      (
        a,
      ): a is {
        type: 'file';
        file: {
          hash: string;
          name: string;
          content?: Array<{ type: string; text?: string }>;
        };
      } => a.type === 'file',
    );

    // Fix for Gemini 3 thoughtSignature: when there are tool calls with encrypted
    // reasoning (thoughtSignature), the model returns 'stop' but expects continuation.
    // Override to 'tool-calls' so the SDK knows to continue the conversation.
    const hasToolCalls =
      choice.message.tool_calls && choice.message.tool_calls.length > 0;
    const hasEncryptedReasoning = reasoningDetails.some(
      (d) => d.type === ReasoningDetailType.Encrypted && d.data,
    );
    const shouldOverrideFinishReason =
      hasToolCalls && hasEncryptedReasoning && choice.finish_reason === 'stop';

    const mappedFinishReason = shouldOverrideFinishReason
      ? createFinishReason('tool-calls', choice.finish_reason ?? undefined)
      : mapOpenRouterFinishReason(choice.finish_reason);

    // Fix for #420: When finishReason is 'other' (unknown/missing) but tool calls
    // were made, infer 'tool-calls' so agentic loops continue correctly.
    const effectiveFinishReason =
      hasToolCalls && mappedFinishReason.unified === 'other'
        ? createFinishReason('tool-calls', mappedFinishReason.raw)
        : mappedFinishReason;

    return {
      content,
      finishReason: effectiveFinishReason,
      usage: usageInfo,
      warnings: [],
      providerMetadata: {
        openrouter: OpenRouterProviderMetadataSchema.parse({
          provider: response.provider ?? '',
          reasoning_details: choice.message.reasoning_details ?? [],
          annotations:
            fileAnnotations && fileAnnotations.length > 0
              ? fileAnnotations
              : undefined,
          usage: {
            promptTokens: usageInfo.inputTokens.total ?? 0,
            completionTokens: usageInfo.outputTokens.total ?? 0,
            totalTokens:
              (usageInfo.inputTokens.total ?? 0) +
              (usageInfo.outputTokens.total ?? 0),
            ...(response.usage?.cost != null
              ? { cost: response.usage.cost }
              : {}),
            ...(response.usage?.is_byok != null
              ? { isByok: response.usage.is_byok }
              : {}),
            ...(response.usage?.prompt_tokens_details?.cached_tokens != null
              ? {
                  promptTokensDetails: {
                    cachedTokens:
                      response.usage.prompt_tokens_details.cached_tokens,
                  },
                }
              : {}),
            ...(response.usage?.completion_tokens_details?.reasoning_tokens !=
            null
              ? {
                  completionTokensDetails: {
                    reasoningTokens:
                      response.usage.completion_tokens_details.reasoning_tokens,
                  },
                }
              : {}),
            ...(response.usage?.cost_details?.upstream_inference_cost != null
              ? {
                  costDetails: {
                    upstreamInferenceCost:
                      response.usage.cost_details.upstream_inference_cost,
                  },
                }
              : {}),
          },
        }),
      },
      request: { body: args },
      response: {
        id: response.id,
        modelId: response.model,
        headers: responseHeaders,
        body: response,
      },
    };
  }

  async doStream(options: LanguageModelV4CallOptions): Promise<{
    stream: ReadableStream<LanguageModelV4StreamPart>;
    warnings: Array<SharedV4Warning>;
    request?: { body?: unknown };
    response?: LanguageModelV4ResponseMetadata & {
      headers?: SharedV4Headers;
      body?: unknown;
    };
  }> {
    const providerOptions = options.providerOptions || {};
    const openrouterOptions = providerOptions.openrouter || {};

    // Extract cacheControl (camelCase) and normalize to cache_control (snake_case)
    const {
      cacheControl,
      provider: runtimeProvider,
      ...restOpenrouterOptions
    } = openrouterOptions as Record<string, unknown>;

    const providerRouting = this.getMergedProvider(runtimeProvider);

    const args = {
      ...this.getArgs(options),
      ...restOpenrouterOptions,
      // Support both cacheControl (camelCase) and cache_control (snake_case)
      // from providerOptions, in addition to settings.cache_control
      ...(cacheControl != null && !('cache_control' in restOpenrouterOptions)
        ? { cache_control: cacheControl }
        : {}),
      // Always set so non-object `provider` values from getArgs never leak;
      // `undefined` is dropped from the JSON body.
      provider: providerRouting,
    };

    const { value: response, responseHeaders } = await postJsonToApi({
      url: this.config.url({
        path: '/chat/completions',
        modelId: this.modelId,
      }),
      headers: combineHeaders(this.config.headers(), options.headers),
      body: {
        ...args,
        stream: true,

        // only include stream_options when in strict compatibility mode:
        stream_options:
          this.config.compatibility === 'strict'
            ? {
                include_usage: true,
                // If user has requested usage accounting, make sure we get it in the stream
                ...(this.settings.usage?.include
                  ? { include_usage: true }
                  : {}),
              }
            : undefined,
      },
      failedResponseHandler: openrouterFailedResponseHandler,
      successfulResponseHandler: createEventSourceResponseHandler(
        OpenRouterStreamChatCompletionChunkSchema,
      ),
      abortSignal: options.abortSignal,
      fetch: this.config.fetch,
    });

    let streamError: unknown;
    const safeResponse = withStreamErrorHandling(response, (err) => {
      streamError = err;
    });

    const toolCalls: Array<{
      id: string;
      // The id as sent by the provider ('' when missing). Used to detect a new
      // tool call that reuses an index; `id` may be regenerated for uniqueness.
      providerId: string;
      type: 'function';
      function: {
        name: string;
        arguments: string;
      };
      inputStarted: boolean;
      sent: boolean;
    }> = [];

    // Track seen tool call IDs to ensure uniqueness. Some providers
    // return empty, null, or duplicate IDs for parallel tool calls.
    const seenToolCallIds = new Set<string>();

    // Maps the provider's tool call `index` to a slot in `toolCalls`. Slots
    // are assigned densely in arrival order, so a provider index can be
    // re-pointed at a new slot when a different tool call reuses it.
    const toolCallSlotByIndex = new Map<number, number>();

    let finishReason: LanguageModelV4FinishReason = createFinishReason('other');
    let receivedFinishReason = false;
    let receivedUsage = false;
    const usage: LanguageModelV4Usage = {
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: undefined,
        text: undefined,
        reasoning: undefined,
      },
      raw: undefined,
    };

    // Track provider-specific usage information
    const openrouterUsage: Partial<OpenRouterUsageAccounting> = {};

    // Track raw usage from the API response for usage.raw
    let rawUsage: JSONObject | undefined;

    // Track reasoning details to preserve for multi-turn conversations
    const accumulatedReasoningDetails: ReasoningDetailUnion[] = [];

    // Track whether reasoning_details have been attached to a tool call
    // For parallel tool calls (e.g., Claude with thinking), only the first tool call
    // should have reasoning_details to avoid duplicating thinking blocks
    let reasoningDetailsAttachedToToolCall = false;

    // Track file annotations to expose in providerMetadata
    const accumulatedFileAnnotations: FileAnnotation[] = [];

    let textStarted = false;
    let reasoningStarted = false;
    let textId: string | undefined;
    let reasoningId: string | undefined;
    let openrouterResponseId: string | undefined;
    let provider: string | undefined;
    const warnings: Array<SharedV4Warning> = [];

    return {
      stream: safeResponse.pipeThrough(
        new TransformStream<
          ParseResult<
            z.infer<typeof OpenRouterStreamChatCompletionChunkSchema>
          >,
          LanguageModelV4StreamPart
        >({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings });
          },

          transform(chunk, controller) {
            // Emit raw chunk if requested (before anything else)
            if (options.includeRawChunks) {
              controller.enqueue({ type: 'raw', rawValue: chunk.rawValue });
            }

            // handle failed chunk parsing / validation:
            if (!chunk.success) {
              finishReason = createFinishReason('error');
              controller.enqueue({ type: 'error', error: chunk.error });
              return;
            }

            const value = chunk.value;

            // handle error chunks:
            if ('error' in value) {
              finishReason = createFinishReason('error');
              controller.enqueue({ type: 'error', error: value.error });
              return;
            }

            if (value.provider) {
              provider = value.provider;
            }

            if (value.id) {
              openrouterResponseId = value.id;
              controller.enqueue({
                type: 'response-metadata',
                id: value.id,
              });
            }

            if (value.model) {
              controller.enqueue({
                type: 'response-metadata',
                modelId: value.model,
              });
            }

            if (value.usage != null) {
              receivedUsage = true;
              const computed = computeTokenUsage(value.usage);
              Object.assign(usage.inputTokens, computed.inputTokens);
              Object.assign(usage.outputTokens, computed.outputTokens);

              rawUsage = value.usage as JSONObject;

              const promptTokens = value.usage.prompt_tokens ?? 0;
              const completionTokens = value.usage.completion_tokens ?? 0;
              openrouterUsage.promptTokens = promptTokens;

              if (value.usage.prompt_tokens_details) {
                openrouterUsage.promptTokensDetails = {
                  cachedTokens:
                    value.usage.prompt_tokens_details.cached_tokens ?? 0,
                };
              }

              openrouterUsage.completionTokens = completionTokens;
              if (value.usage.completion_tokens_details) {
                openrouterUsage.completionTokensDetails = {
                  reasoningTokens:
                    value.usage.completion_tokens_details.reasoning_tokens ?? 0,
                };
              }

              if (value.usage.cost != null) {
                openrouterUsage.cost = value.usage.cost;
              }
              if (value.usage.is_byok != null) {
                openrouterUsage.isByok = value.usage.is_byok;
              }
              openrouterUsage.totalTokens = value.usage.total_tokens;
              const upstreamInferenceCost =
                value.usage.cost_details?.upstream_inference_cost;
              if (upstreamInferenceCost != null) {
                openrouterUsage.costDetails = {
                  upstreamInferenceCost,
                };
              }
            }

            const choice = value.choices[0];

            if (choice?.finish_reason != null) {
              finishReason = mapOpenRouterFinishReason(choice.finish_reason);
              receivedFinishReason = true;
            }

            if (choice?.delta == null) {
              return;
            }

            const delta = choice.delta;

            const emitReasoningChunk = (chunkText: string) => {
              if (!reasoningStarted) {
                reasoningId = generateId();
                controller.enqueue({
                  type: 'reasoning-start',
                  id: reasoningId,
                });
                reasoningStarted = true;
              }
              controller.enqueue({
                type: 'reasoning-delta',
                delta: chunkText,
                id: reasoningId || generateId(),
              });
            };

            if (delta.reasoning_details && delta.reasoning_details.length > 0) {
              // Accumulate reasoning_details to preserve for multi-turn conversations.
              // Merge consecutive same-type text/summary deltas into a single
              // entry. Providers (e.g. OpenAI `openai-responses-v1`) stream a
              // logical reasoning block as many small deltas that all carry the
              // same `index` (frequently `index: 0`), so `index` cannot be used
              // to reassemble the array — reassembly is driven by the `type`
              // transition instead. Without merging summary deltas the array
              // fragments into one entry per delta, which breaks multi-turn
              // round-tripping when re-submitted (see issue #519, langchain #36400).
              for (const detail of delta.reasoning_details) {
                const lastDetail =
                  accumulatedReasoningDetails[
                    accumulatedReasoningDetails.length - 1
                  ];

                if (detail.type === ReasoningDetailType.Text) {
                  // A signature closes the text detail it signs: once the last
                  // text detail is signed, the next text delta starts a new
                  // block (e.g. multiple signed Anthropic thinking blocks).
                  if (
                    lastDetail?.type === ReasoningDetailType.Text &&
                    !lastDetail.signature
                  ) {
                    // Merge with the previous text detail
                    lastDetail.text =
                      (lastDetail.text || '') + (detail.text || '');

                    // Only copy defined values: assigning `undefined` keys
                    // breaks AI SDK prompt validation on replay (#540).
                    if (!lastDetail.signature && detail.signature) {
                      lastDetail.signature = detail.signature;
                    }

                    if (!lastDetail.format && detail.format) {
                      lastDetail.format = detail.format;
                    }
                  } else {
                    // Start a new text detail
                    accumulatedReasoningDetails.push({ ...detail });
                  }
                } else if (detail.type === ReasoningDetailType.Summary) {
                  if (lastDetail?.type === ReasoningDetailType.Summary) {
                    // Merge consecutive summary deltas by concatenating text
                    lastDetail.summary =
                      (lastDetail.summary || '') + (detail.summary || '');

                    if (!lastDetail.format && detail.format) {
                      lastDetail.format = detail.format;
                    }
                  } else {
                    // Start a new summary detail
                    accumulatedReasoningDetails.push({ ...detail });
                  }
                } else {
                  // Encrypted details are opaque blobs (each has its own id);
                  // they are discrete and must be pushed as-is, never merged.
                  accumulatedReasoningDetails.push(detail);
                }
              }

              // Only emit reasoning events if text content has not started yet.
              // Late-arriving reasoning_details (e.g. a signature-only delta
              // after text has begun) are still accumulated above for multi-turn
              // roundtrip via the finish event's providerMetadata, but must not
              // start a new reasoning block — doing so would create duplicate
              // reasoning parts in the UIMessage.
              if (!textStarted) {
                for (const detail of delta.reasoning_details) {
                  switch (detail.type) {
                    case ReasoningDetailType.Text: {
                      // Emit even when detail.text is empty/undefined — a signature-only
                      // delta (no text, just signature) must still be emitted so that
                      // the signature propagates to the reasoning part's providerMetadata.
                      emitReasoningChunk(detail.text || '');
                      break;
                    }
                    case ReasoningDetailType.Encrypted: {
                      // Encrypted reasoning is an opaque blob for multi-turn
                      // roundtripping. It is accumulated in
                      // accumulatedReasoningDetails but does not produce a
                      // visible reasoning delta.
                      break;
                    }
                    case ReasoningDetailType.Summary: {
                      if (detail.summary) {
                        emitReasoningChunk(detail.summary);
                      }
                      break;
                    }
                    default: {
                      detail satisfies never;
                      break;
                    }
                  }
                }
              }
            } else if (delta.reasoning && !textStarted) {
              emitReasoningChunk(delta.reasoning);
            }

            if (delta.content) {
              // If reasoning was previously active and now we're starting text content,
              // we should end the reasoning first to maintain proper order
              if (reasoningStarted && !textStarted) {
                controller.enqueue({
                  type: 'reasoning-end',
                  id: reasoningId || generateId(),
                  // Always include accumulated reasoning_details so the AI SDK can
                  // update the reasoning part's providerMetadata with the correct
                  // signature.  The signature typically arrives in the last delta,
                  // but reasoning-start only carries the first delta's metadata.
                  // An empty array is intentional — it signals the provider produced
                  // no reasoning tokens this turn (e.g. DeepSeek V4).
                  providerMetadata: {
                    openrouter: {
                      reasoning_details: accumulatedReasoningDetails,
                    },
                  },
                });
                reasoningStarted = false; // Mark as ended so we don't end it again in flush
              }

              if (!textStarted) {
                textId = openrouterResponseId || generateId();
                controller.enqueue({
                  type: 'text-start',
                  id: textId,
                });
                textStarted = true;
              }
              controller.enqueue({
                type: 'text-delta',
                delta: delta.content,
                id: textId || generateId(),
              });
            }

            if (delta.annotations) {
              for (const annotation of delta.annotations) {
                if (annotation.type === 'url_citation') {
                  controller.enqueue({
                    type: 'source',
                    sourceType: 'url' as const,
                    id: annotation.url_citation.url,
                    url: annotation.url_citation.url,
                    title: annotation.url_citation.title ?? '',
                    providerMetadata: {
                      openrouter: {
                        content: annotation.url_citation.content ?? '',
                        startIndex: annotation.url_citation.start_index ?? 0,
                        endIndex: annotation.url_citation.end_index ?? 0,
                      },
                    },
                  });
                } else if (annotation.type === 'file') {
                  // Accumulate file annotations to expose in providerMetadata
                  // Type guard to validate structure matches expected shape
                  const file = (annotation as { file?: unknown }).file;
                  if (
                    file &&
                    typeof file === 'object' &&
                    'hash' in file &&
                    'name' in file
                  ) {
                    accumulatedFileAnnotations.push(
                      annotation as FileAnnotation,
                    );
                  }
                }
              }
            }

            if (delta.tool_calls != null) {
              for (const toolCallDelta of delta.tool_calls) {
                const deltaId = toolCallDelta.id || undefined;
                const deltaName = toolCallDelta.function?.name || undefined;
                const lastSlot = toolCalls.length - 1;
                const last = toolCalls[lastSlot];
                // Whether the delta, which carries no index of its own or an
                // index not seen before, continues the most recent tool call:
                // it repeats that call's id, or has no id and no new name. A
                // repeated name alone is ambiguous; it only starts a separate
                // call to the same tool when it brings a new, different JSON
                // object/array after the call's arguments are complete.
                const continuesLast =
                  last != null &&
                  (deltaId != null
                    ? deltaId === last.providerId
                    : deltaName == null ||
                      (deltaName === last.function.name &&
                        !startsSeparateCall(
                          last.function.arguments,
                          toolCallDelta.function?.arguments ?? '',
                        )));
                let slotIndex: number;
                if (toolCallDelta.index != null) {
                  const slot = toolCallSlotByIndex.get(toolCallDelta.index);
                  const existing = slot != null ? toolCalls[slot] : undefined;
                  if (slot != null && existing != null) {
                    // A delta at a known index continues that tool call,
                    // unless it carries a different non-empty id: then it is
                    // a new tool call reusing the index.
                    const isNewCall =
                      deltaId != null &&
                      existing.providerId !== '' &&
                      deltaId !== existing.providerId;
                    slotIndex = isNewCall ? toolCalls.length : slot;
                  } else {
                    // First delta at this index. If the most recent tool call
                    // started without an index, this may be its continuation.
                    const lastIsUnindexed = ![
                      ...toolCallSlotByIndex.values(),
                    ].includes(lastSlot);
                    slotIndex =
                      continuesLast && lastIsUnindexed
                        ? lastSlot
                        : toolCalls.length;
                  }
                  toolCallSlotByIndex.set(toolCallDelta.index, slotIndex);
                } else {
                  // No index (allowed by the schema): a delta with a new id
                  // or, without an id, a new function name starts a new tool
                  // call; anything else continues the most recent one.
                  slotIndex = continuesLast ? lastSlot : toolCalls.length;
                }
                const index = slotIndex;

                // Tool call start. OpenRouter returns all information except the arguments in the first chunk.
                if (toolCalls[index] == null) {
                  if (toolCallDelta.type !== 'function') {
                    throw new InvalidResponseDataError({
                      data: toolCallDelta,
                      message: `Expected 'function' type.`,
                    });
                  }

                  if (toolCallDelta.function?.name == null) {
                    throw new InvalidResponseDataError({
                      data: toolCallDelta,
                      message: `Expected 'function.name' to be a string.`,
                    });
                  }

                  // Ensure the tool call ID is non-empty and unique.
                  // Some providers return empty, null, or duplicate IDs
                  // for parallel tool calls.
                  let toolCallId = toolCallDelta.id ?? '';
                  if (!toolCallId || seenToolCallIds.has(toolCallId)) {
                    toolCallId = generateId();
                  }
                  seenToolCallIds.add(toolCallId);

                  toolCalls[index] = {
                    id: toolCallId,
                    providerId: toolCallDelta.id ?? '',
                    type: 'function',
                    function: {
                      name: toolCallDelta.function.name,
                      arguments: toolCallDelta.function.arguments ?? '',
                    },
                    inputStarted: false,
                    sent: false,
                  };

                  // Stream the initial arguments right away, but do not
                  // finalize the tool call here even if they already parse as
                  // JSON: more argument fragments may follow (#574). Tool
                  // calls are finalized in flush() once the stream is
                  // complete, using the full accumulated arguments.
                  const toolCall = toolCalls[index];
                  if (toolCall.function.arguments) {
                    toolCall.inputStarted = true;
                    controller.enqueue({
                      type: 'tool-input-start',
                      id: toolCall.id,
                      toolName: toolCall.function.name,
                    });
                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: toolCall.id,
                      delta: toolCall.function.arguments,
                    });
                  }
                  continue;
                }

                // existing tool call, merge
                const toolCall = toolCalls[index];

                if (toolCall == null) {
                  throw new InvalidResponseDataError({
                    data: {
                      index,
                      toolCallsLength: toolCalls.length,
                      toolCallDelta,
                    },
                    message: `Tool call at index ${index} is missing during merge.`,
                  });
                }

                if (!toolCall.inputStarted) {
                  toolCall.inputStarted = true;
                  controller.enqueue({
                    type: 'tool-input-start',
                    id: toolCall.id,
                    toolName: toolCall.function.name,
                  });

                  // Emit the initial chunk's arguments as a delta so they are
                  // not silently dropped when the tool call spans multiple chunks.
                  if (toolCall.function.arguments) {
                    controller.enqueue({
                      type: 'tool-input-delta',
                      id: toolCall.id,
                      delta: toolCall.function.arguments,
                    });
                  }
                }

                const deltaArguments = toolCallDelta.function?.arguments ?? '';

                // Some providers resend the full arguments in a later chunk.
                // When the accumulated arguments are already a complete JSON
                // object/array and the delta is an identical copy (ignoring
                // surrounding whitespace), appending it could only produce
                // invalid JSON, so ignore it. The cheap checks on the delta
                // run first to avoid touching the accumulated arguments on
                // every fragment.
                const trimmedDelta = deltaArguments.trim();
                if (
                  (trimmedDelta.startsWith('{') ||
                    trimmedDelta.startsWith('[')) &&
                  trimmedDelta.length <= toolCall.function.arguments.length &&
                  trimmedDelta === toolCall.function.arguments.trim() &&
                  isCompleteJsonContainer(trimmedDelta)
                ) {
                  continue;
                }

                toolCall.function.arguments += deltaArguments;

                // send delta
                controller.enqueue({
                  type: 'tool-input-delta',
                  id: toolCall.id,
                  delta: deltaArguments,
                });

                // The tool call is intentionally not finalized here even when
                // the accumulated arguments happen to parse as JSON: a valid
                // prefix can be followed by more fragments (e.g. an early
                // root close from the upstream), which would yield a
                // truncated tool call followed by stray deltas (#574).
                // Tool calls are finalized in flush().
              }
            }

            if (delta.images != null) {
              for (const image of delta.images) {
                controller.enqueue({
                  type: 'file',
                  mediaType: getMediaType(image.image_url.url, 'image/jpeg'),
                  data: {
                    type: 'data',
                    data: getBase64FromDataUrl(image.image_url.url),
                  },
                });
              }
            }
          },

          flush(controller) {
            const hasToolCalls = toolCalls.length > 0;

            if (streamError != null) {
              finishReason = createFinishReason('error');
              controller.enqueue({ type: 'error', error: streamError });
            }

            // Fix for Gemini 3 thoughtSignature: when there are tool calls with encrypted
            // reasoning (thoughtSignature), the model returns 'stop' but expects continuation.
            // Override to 'tool-calls' so the SDK knows to continue the conversation.
            const hasEncryptedReasoning = accumulatedReasoningDetails.some(
              (d) => d.type === ReasoningDetailType.Encrypted && d.data,
            );
            if (
              hasToolCalls &&
              hasEncryptedReasoning &&
              finishReason.unified === 'stop'
            ) {
              finishReason = createFinishReason('tool-calls', finishReason.raw);
            }

            // A stream that ends without any finish reason or usage while a tool
            // call's arguments are still incomplete JSON was cut off. Report it
            // rather than inferring a finished call with synthesized '{}' input.
            // Skip when an error was already reported: a stream error, an error
            // payload or a chunk that failed validation.
            const completedOrFailed =
              receivedFinishReason ||
              receivedUsage ||
              finishReason.unified === 'error';
            if (!completedOrFailed) {
              const incompleteToolCalls = toolCalls.filter(
                (toolCall) =>
                  toolCall != null &&
                  !toolCall.sent &&
                  !isParsableJson(toolCall.function.arguments),
              );
              if (incompleteToolCalls.length > 0) {
                finishReason = createFinishReason('error');
                controller.enqueue({
                  type: 'error',
                  error: new InvalidResponseDataError({
                    data: incompleteToolCalls.map((toolCall) => ({
                      id: toolCall.id,
                      name: toolCall.function.name,
                      arguments: toolCall.function.arguments,
                    })),
                    message:
                      'Stream ended before the tool call arguments were complete.',
                  }),
                });
              }
            }

            // Fix for #420: When finishReason is 'other' (unknown/missing) but tool calls
            // were made, infer 'tool-calls' so agentic loops continue correctly.
            if (hasToolCalls && finishReason.unified === 'other') {
              finishReason = createFinishReason('tool-calls', finishReason.raw);
            }

            // Finalize tool calls now that the stream is complete, using the
            // full accumulated arguments. When the model signalled completion
            // ('tool-calls' or 'stop'), forward every tool call, including
            // invalid JSON so the AI SDK can report it or run
            // experimental_repairToolCall. Otherwise (e.g. 'length', 'error',
            // 'content-filter') only forward tool calls whose arguments are
            // complete, parsable JSON.
            const modelCompleted =
              finishReason.unified === 'tool-calls' ||
              finishReason.unified === 'stop';
            for (const toolCall of toolCalls) {
              if (
                toolCall &&
                !toolCall.sent &&
                (modelCompleted || isParsableJson(toolCall.function.arguments))
              ) {
                // Forward invalid JSON as-is so the AI SDK can report it or
                // run experimental_repairToolCall; '{}' only when nothing
                // was streamed (no-argument tool calls).
                const input =
                  toolCall.function.arguments.trim() === ''
                    ? '{}'
                    : toolCall.function.arguments;

                // Emit the full tool-input lifecycle for unsent tool calls.
                // If inputStarted is false, the tool call was never partially
                // streamed — emit start + delta + end.
                // If inputStarted is true, start and deltas were already
                // emitted during streaming — only emit end.
                if (!toolCall.inputStarted) {
                  controller.enqueue({
                    type: 'tool-input-start',
                    id: toolCall.id,
                    toolName: toolCall.function.name,
                  });
                  controller.enqueue({
                    type: 'tool-input-delta',
                    id: toolCall.id,
                    delta: input,
                  });
                }

                controller.enqueue({
                  type: 'tool-input-end',
                  id: toolCall.id,
                });

                // Only attach reasoning_details to the first tool call to avoid
                // duplicating thinking blocks for parallel tool calls (Claude)
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: toolCall.id,
                  toolName: toolCall.function.name,
                  input,
                  providerMetadata: !reasoningDetailsAttachedToToolCall
                    ? {
                        openrouter: {
                          reasoning_details: accumulatedReasoningDetails,
                        },
                      }
                    : undefined,
                });
                reasoningDetailsAttachedToToolCall = true;
                toolCall.sent = true;
              } else if (toolCall && !toolCall.sent && toolCall.inputStarted) {
                // The tool call is dropped (incomplete arguments on e.g.
                // 'length' or 'error'), but its input was already streamed:
                // close it so consumers do not leave it in input-streaming.
                controller.enqueue({
                  type: 'tool-input-end',
                  id: toolCall.id,
                });
              }
            }

            // End reasoning first if it was started, to maintain proper order
            if (reasoningStarted) {
              controller.enqueue({
                type: 'reasoning-end',
                id: reasoningId || generateId(),
                // Always include accumulated reasoning_details so the AI SDK can
                // update the reasoning part's providerMetadata.  An empty array is
                // intentional — it signals the provider produced no reasoning tokens.
                providerMetadata: {
                  openrouter: {
                    reasoning_details: accumulatedReasoningDetails,
                  },
                },
              });
            } else if (
              reasoningId === undefined &&
              !reasoningDetailsAttachedToToolCall &&
              accumulatedReasoningDetails.length > 0
            ) {
              // Reasoning details without visible text (e.g. only
              // reasoning.encrypted) produced no reasoning part. Emit an
              // empty one carrying them: the finish metadata is not copied
              // into the assistant message, so they would not be replayed
              // on the next turn.
              const emptyReasoningId = generateId();
              controller.enqueue({
                type: 'reasoning-start',
                id: emptyReasoningId,
              });
              controller.enqueue({
                type: 'reasoning-end',
                id: emptyReasoningId,
                providerMetadata: {
                  openrouter: {
                    reasoning_details: accumulatedReasoningDetails,
                  },
                },
              });
            }
            if (textStarted) {
              controller.enqueue({
                type: 'text-end',
                id: textId || generateId(),
              });
            }

            const openrouterMetadata: {
              usage: Partial<OpenRouterUsageAccounting>;
              provider?: string;
              reasoning_details?: ReasoningDetailUnion[];
              annotations?: FileAnnotation[];
            } = {
              usage: openrouterUsage,
            };

            // Only include provider if it's actually set
            if (provider !== undefined) {
              openrouterMetadata.provider = provider;
            }

            // Always include reasoning_details in finish metadata, even when empty.
            // Some providers (e.g. DeepSeek V4) return reasoning_details: [] on turns
            // where they produced no visible reasoning tokens, and they require the
            // field to be sent back in subsequent turns to maintain conversation state.
            openrouterMetadata.reasoning_details = accumulatedReasoningDetails;

            // Include accumulated file annotations if any were received
            if (accumulatedFileAnnotations.length > 0) {
              openrouterMetadata.annotations = accumulatedFileAnnotations;
            }

            // Fix for #419: When standard usage totals are still undefined but
            // openrouterUsage has valid token data, copy values as a fallback.
            // Some providers may deliver usage in a format where the standard
            // usage fields don't get populated through computeTokenUsage().
            if (
              usage.inputTokens.total === undefined &&
              openrouterUsage.promptTokens !== undefined
            ) {
              usage.inputTokens.total = openrouterUsage.promptTokens;
            }
            if (
              usage.outputTokens.total === undefined &&
              openrouterUsage.completionTokens !== undefined
            ) {
              usage.outputTokens.total = openrouterUsage.completionTokens;
            }

            // Set raw usage before emitting finish event
            usage.raw = rawUsage;

            controller.enqueue({
              type: 'finish',
              finishReason,
              usage,
              providerMetadata: {
                openrouter: openrouterMetadata,
              },
            });
          },
        }),
      ),
      warnings,
      request: { body: args },
      response: { headers: responseHeaders },
    };
  }
}

/**
 * Maps a provider-defined tool to the OpenRouter API server tool format.
 *
 * Provider tool IDs follow the format `openrouter.<tool_name>`, which maps
 * to `openrouter:<tool_name>` in the API request tools array.
 */
function mapProviderTool(
  tool: LanguageModelV4ProviderTool,
): Record<string, unknown> {
  // Convert provider tool ID format (openrouter.web_search)
  // to OpenRouter API format (openrouter:web_search)
  const [provider, toolName] = tool.id.split('.');
  const apiToolType = `${provider}:${toolName}`;

  // Map camelCase args to snake_case for the API
  const mappedArgs: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tool.args)) {
    if (value !== undefined) {
      mappedArgs[camelToSnake(key)] = value;
    }
  }

  return {
    type: apiToolType,
    ...mappedArgs,
  };
}

/**
 * Converts a camelCase string to snake_case.
 */
function camelToSnake(str: string): string {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * Whether `text` is a complete JSON object or array. Appending any further
 * non-whitespace text to such a value can never yield valid JSON.
 */
function isCompleteJsonContainer(text: string): boolean {
  const trimmed = text.trim();
  return (
    (trimmed.startsWith('{') || trimmed.startsWith('[')) &&
    isParsableJson(trimmed)
  );
}

/**
 * For a delta that repeats the previous tool call's name without an id or
 * index: whether it is a separate call rather than a continuation. That is
 * only the case when the previous arguments are a complete JSON object/array
 * and the delta starts a new, different one. The cheap string checks run
 * first so the full parse only happens at such a boundary.
 */
function startsSeparateCall(
  previousArguments: string,
  deltaArguments: string,
): boolean {
  const next = deltaArguments.trimStart();
  const previous = previousArguments.trimEnd();
  return (
    (next.startsWith('{') || next.startsWith('[')) &&
    (previous.endsWith('}') || previous.endsWith(']')) &&
    next.trimEnd() !== previous.trimStart() &&
    isCompleteJsonContainer(previous)
  );
}
