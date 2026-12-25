import type {
  EmbeddingModelV4,
  EmbeddingModelV4CallOptions,
  EmbeddingModelV4Result,
} from '@ai-sdk/provider';
import type {
  OpenRouterEmbeddingModelId,
  OpenRouterEmbeddingSettings,
} from '../types/openrouter-embedding-settings';

import { InvalidResponseDataError } from '@ai-sdk/provider';
import {
  combineHeaders,
  createJsonResponseHandler,
  postJsonToApi,
} from '@ai-sdk/provider-utils';
import { openrouterFailedResponseHandler } from '../schemas/error-response';
import { OpenRouterProviderMetadataSchema } from '../schemas/provider-metadata';
import { mergeProviderRouting } from '../utils/merge-provider-routing';
import { OpenRouterEmbeddingResponseSchema } from './schemas';

type OpenRouterEmbeddingConfig = {
  provider: string;
  headers: () => Record<string, string | undefined>;
  url: (options: { modelId: string; path: string }) => string;
  fetch?: typeof fetch;
  extraBody?: Record<string, unknown>;
};

export class OpenRouterEmbeddingModel implements EmbeddingModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly provider = 'openrouter';
  readonly modelId: OpenRouterEmbeddingModelId;
  readonly settings: OpenRouterEmbeddingSettings;
  readonly maxEmbeddingsPerCall = undefined;
  readonly supportsParallelCalls = true;

  private readonly config: OpenRouterEmbeddingConfig;

  constructor(
    modelId: OpenRouterEmbeddingModelId,
    settings: OpenRouterEmbeddingSettings,
    config: OpenRouterEmbeddingConfig,
  ) {
    this.modelId = modelId;
    this.settings = settings;
    this.config = config;
  }

  async doEmbed(
    options: EmbeddingModelV4CallOptions,
  ): Promise<EmbeddingModelV4Result> {
    const { values, dimensions, abortSignal, headers } = options;

    // Call-time options (`providerOptions.openrouter`) are passed through to
    // the request body, mirroring the chat and completion models. `model` and
    // `input` are dropped so call-time options cannot change which model is
    // used or which values are embedded.
    const {
      provider: runtimeProvider,
      model: _ignoredModel,
      input: _ignoredInput,
      ...runtimeOptions
    } = options.providerOptions?.openrouter ?? {};

    // Provider routing preferences are shallow merged rather than replaced,
    // with the same precedence as the rest of the body (later wins).
    // A call-time `provider: null` clears routing entirely.
    const providerRouting = mergeProviderRouting(
      [
        this.settings.provider,
        this.config.extraBody?.provider,
        this.settings.extraBody?.provider,
      ],
      runtimeProvider,
    );

    const args = {
      model: this.modelId,
      input: values,
      user: this.settings.user,
      ...this.config.extraBody,
      ...this.settings.extraBody,
      ...runtimeOptions,
      // The call-level `dimensions` option overrides configured values;
      // a defined `providerOptions.openrouter.dimensions` overrides both.
      ...(dimensions != null &&
        runtimeOptions.dimensions === undefined && { dimensions }),
      provider: providerRouting,
    };

    const { value: responseValue, responseHeaders } = await postJsonToApi({
      url: this.config.url({
        path: '/embeddings',
        modelId: this.modelId,
      }),
      headers: combineHeaders(this.config.headers(), headers),
      body: args,
      failedResponseHandler: openrouterFailedResponseHandler,
      successfulResponseHandler: createJsonResponseHandler(
        OpenRouterEmbeddingResponseSchema,
      ),
      abortSignal,
      fetch: this.config.fetch,
    });

    // The AI SDK pairs vectors with inputs by position. Use the response
    // index when present and leave the raw response in its original order.
    const embeddings = new Array<number[]>(responseValue.data.length);
    for (const [position, item] of responseValue.data.entries()) {
      const index = item.index ?? position;
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= embeddings.length ||
        embeddings[index] !== undefined
      ) {
        throw new InvalidResponseDataError({
          data: { index, position, count: embeddings.length },
          message: 'Invalid or duplicate embedding index.',
        });
      }
      embeddings[index] = item.embedding;
    }

    return {
      embeddings,
      usage: responseValue.usage
        ? { tokens: responseValue.usage.prompt_tokens }
        : undefined,
      providerMetadata: {
        openrouter: OpenRouterProviderMetadataSchema.parse({
          provider: responseValue.provider ?? '',
          usage: {
            promptTokens: responseValue.usage?.prompt_tokens ?? 0,
            completionTokens: 0,
            totalTokens: responseValue.usage?.total_tokens ?? 0,
            ...(responseValue.usage?.cost != null
              ? { cost: responseValue.usage.cost }
              : {}),
          },
        }),
      },
      response: {
        headers: responseHeaders,
        body: responseValue,
      },
      warnings: [],
    };
  }
}
