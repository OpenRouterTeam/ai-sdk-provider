import type {
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';

import { APICallError, UnsupportedFunctionalityError } from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server';
import { generateText, streamText } from 'ai';
import { afterAll, afterEach, assert, beforeAll, vi } from 'vitest';
import { createOpenRouter } from '../provider';

vi.mock('@/src/version', () => ({
  VERSION: '0.0.0-test',
}));

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const TEST_LOGPROBS = {
  tokens: [' ever', ' after', '.\n\n', 'The', ' end', '.'],
  token_logprobs: [
    -0.0664508, -0.014520033, -1.3820221, -0.7890417, -0.5323165, -0.10247037,
  ],
  top_logprobs: [
    {
      ' ever': -0.0664508,
    },
    {
      ' after': -0.014520033,
    },
    {
      '.\n\n': -1.3820221,
    },
    {
      The: -0.7890417,
    },
    {
      ' end': -0.5323165,
    },
    {
      '.': -0.10247037,
    },
  ] as Record<string, number>[],
};

const provider = createOpenRouter({
  apiKey: 'test-api-key',
  compatibility: 'strict',
});

const model = provider.completion('openai/gpt-3.5-turbo-instruct');

describe('doGenerate', () => {
  const server = createTestServer({
    'https://openrouter.ai/api/v1/completions': {
      response: { type: 'json-value', body: {} },
    },
  });

  beforeAll(() => server.server.start());
  afterEach(() => server.server.reset());
  afterAll(() => server.server.stop());

  function prepareJsonResponse({
    content = '',
    usage = {
      prompt_tokens: 4,
      total_tokens: 34,
      completion_tokens: 30,
    },
    logprobs = null,
    finish_reason = 'stop',
    provider,
  }: {
    content?: string;
    usage?: {
      prompt_tokens: number;
      total_tokens: number;
      completion_tokens: number;
      cost?: number;
      prompt_tokens_details?: {
        cached_tokens: number;
      };
      completion_tokens_details?: {
        reasoning_tokens: number;
      };
      cost_details?: {
        upstream_inference_cost: number;
      };
      is_byok?: boolean;
    };
    logprobs?: {
      tokens: string[];
      token_logprobs: number[];
      top_logprobs: Record<string, number>[];
    } | null;
    finish_reason?: string;
    provider?: string;
  }) {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'json-value',
      body: {
        id: 'cmpl-96cAM1v77r4jXa4qb2NSmRREV5oWB',
        object: 'text_completion',
        created: 1711363706,
        model: 'openai/gpt-3.5-turbo-instruct',
        provider,
        choices: [
          {
            text: content,
            index: 0,
            logprobs,
            finish_reason,
          },
        ],
        usage,
      },
    };
  }

  it('should extract text response', async () => {
    prepareJsonResponse({ content: 'Hello, World!' });

    const { content } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const text = content[0]?.type === 'text' ? content[0].text : '';

    expect(text).toStrictEqual('Hello, World!');
  });

  it('should extract usage', async () => {
    prepareJsonResponse({
      content: '',
      usage: { prompt_tokens: 20, total_tokens: 25, completion_tokens: 5 },
    });

    const { usage } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(usage).toStrictEqual({
      inputTokens: {
        total: 20,
        noCache: 20,
        cacheRead: 0,
        cacheWrite: undefined,
      },
      outputTokens: {
        total: 5,
        text: 5,
        reasoning: 0,
      },
      raw: {
        prompt_tokens: 20,
        total_tokens: 25,
        completion_tokens: 5,
      },
    });
  });

  it('should compute noCache and text from detail fields in doGenerate', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 100,
        total_tokens: 150,
        completion_tokens: 50,
        prompt_tokens_details: { cached_tokens: 20 },
        completion_tokens_details: { reasoning_tokens: 10 },
      },
    });

    const { usage } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(usage.inputTokens).toStrictEqual({
      total: 100,
      noCache: 80,
      cacheRead: 20,
      cacheWrite: undefined,
    });
    expect(usage.outputTokens).toStrictEqual({
      total: 50,
      text: 40,
      reasoning: 10,
    });
  });

  it('should return providerMetadata with usage and provider', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 10,
        total_tokens: 20,
        completion_tokens: 10,
        cost: 0.0001,
      },
      provider: 'openai',
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata).toStrictEqual({
      openrouter: {
        provider: 'openai',
        usage: {
          promptTokens: 10,
          completionTokens: 10,
          totalTokens: 20,
          cost: 0.0001,
        },
      },
    });
  });

  it('should omit cost from providerMetadata when undefined', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 10,
        total_tokens: 20,
        completion_tokens: 10,
      },
      provider: 'google',
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const openrouterMetadata = providerMetadata?.openrouter as {
      provider?: string;
      usage?: { cost?: number };
    };

    expect(openrouterMetadata?.provider).toBe('google');
    expect(openrouterMetadata?.usage?.cost).toBeUndefined();
    expect('cost' in (openrouterMetadata?.usage ?? {})).toBe(false);
  });

  it('should include cost: 0 in providerMetadata when cost is zero', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 10,
        total_tokens: 20,
        completion_tokens: 10,
        cost: 0,
      },
      provider: 'openai',
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const openrouterMetadata = providerMetadata?.openrouter as {
      usage?: { cost?: number };
    };

    expect(openrouterMetadata?.usage?.cost).toBe(0);
  });

  it('should default provider to empty string when not returned by API', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 10,
        total_tokens: 20,
        completion_tokens: 10,
      },
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    const openrouterMetadata = providerMetadata?.openrouter as {
      provider?: string;
    };

    expect(openrouterMetadata?.provider).toBe('');
  });

  it('should include token details in providerMetadata when provided', async () => {
    prepareJsonResponse({
      content: 'Hello',
      usage: {
        prompt_tokens: 100,
        total_tokens: 150,
        completion_tokens: 50,
        prompt_tokens_details: {
          cached_tokens: 80,
        },
        completion_tokens_details: {
          reasoning_tokens: 20,
        },
        cost_details: {
          upstream_inference_cost: 0.005,
        },
      },
      provider: 'anthropic',
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata).toStrictEqual({
      openrouter: {
        provider: 'anthropic',
        usage: {
          promptTokens: 100,
          completionTokens: 50,
          totalTokens: 150,
          promptTokensDetails: {
            cachedTokens: 80,
          },
          completionTokensDetails: {
            reasoningTokens: 20,
          },
          costDetails: {
            upstreamInferenceCost: 0.005,
          },
        },
      },
    });
  });

  it.each([
    true,
    false,
  ])('should forward is_byok: %s to providerMetadata usage', async (isByok) => {
    prepareJsonResponse({
      usage: {
        prompt_tokens: 10,
        completion_tokens: 20,
        total_tokens: 30,
        is_byok: isByok,
      },
    });

    const { providerMetadata } = await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(providerMetadata?.openrouter?.usage).toMatchObject({ isByok });
  });

  it('should extract logprobs', async () => {
    prepareJsonResponse({ logprobs: TEST_LOGPROBS });

    const provider = createOpenRouter({ apiKey: 'test-api-key' });

    await provider
      .completion('openai/gpt-3.5-turbo', { logprobs: 1 })
      .doGenerate({
        prompt: TEST_PROMPT,
      });
  });

  it('should extract finish reason', async () => {
    prepareJsonResponse({
      content: '',
      finish_reason: 'stop',
    });

    const { finishReason } = await provider
      .completion('openai/gpt-3.5-turbo-instruct')
      .doGenerate({
        prompt: TEST_PROMPT,
      });

    expect(finishReason).toStrictEqual({ unified: 'stop', raw: 'stop' });
  });

  it('should support unknown finish reason', async () => {
    prepareJsonResponse({
      content: '',
      finish_reason: 'eos',
    });

    const { finishReason } = await provider
      .completion('openai/gpt-3.5-turbo-instruct')
      .doGenerate({
        prompt: TEST_PROMPT,
      });

    expect(finishReason).toStrictEqual({ unified: 'other', raw: 'eos' });
  });

  it('should throw APICallError when the choice carries an error next to partial output', async () => {
    const error = {
      code: 502,
      message: 'Provider disconnected mid-stream',
      metadata: { error_type: 'provider_unavailable' },
    };
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'json-value',
      body: {
        id: 'gen-123',
        model: 'openai/gpt-3.5-turbo-instruct',
        choices: [
          {
            index: 0,
            text: 'partial output...',
            finish_reason: 'error',
            error,
          },
        ],
      },
    };

    const thrown = await model
      .doGenerate({ prompt: TEST_PROMPT })
      .catch((e: unknown) => e);

    assert(APICallError.isInstance(thrown));
    expect(thrown.message).toBe('Provider disconnected mid-stream');
    expect(thrown.statusCode).toBe(200);
    expect(thrown.isRetryable).toBe(false);
    expect(thrown.data).toMatchObject(error);
    // The partial output stays reachable through the raw body.
    expect(JSON.parse(thrown.responseBody ?? '')).toMatchObject({
      choices: [{ text: 'partial output...' }],
    });
  });

  it('should use the upstream error detail from a choice error', async () => {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'json-value',
      body: {
        id: 'gen-123',
        model: 'openai/gpt-3.5-turbo-instruct',
        choices: [
          {
            index: 0,
            text: '',
            finish_reason: 'error',
            error: {
              code: 502,
              message: 'Provider returned error',
              metadata: {
                provider_name: 'OpenAI',
                raw: '{"error":{"message":"Overloaded"}}',
              },
            },
          },
        ],
      },
    };

    const thrown = await model
      .doGenerate({ prompt: TEST_PROMPT })
      .catch((e: unknown) => e);

    assert(APICallError.isInstance(thrown));
    expect(thrown.message).toBe('[OpenAI] Overloaded');
  });

  it('should parse responses whose choice has a null error', async () => {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'json-value',
      body: {
        id: 'gen-123',
        model: 'openai/gpt-3.5-turbo-instruct',
        choices: [
          { index: 0, text: 'Hello!', finish_reason: 'stop', error: null },
        ],
      },
    };

    const { content } = await model.doGenerate({ prompt: TEST_PROMPT });

    expect(content).toStrictEqual([{ type: 'text', text: 'Hello!' }]);
  });

  it('should pass the model and the prompt', async () => {
    prepareJsonResponse({ content: '' });

    await model.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0]!.requestBodyJson).toStrictEqual({
      model: 'openai/gpt-3.5-turbo-instruct',
      prompt: 'Hello',
    });
  });

  it('should pass the models array when provided', async () => {
    prepareJsonResponse({ content: '' });

    const customModel = provider.completion('openai/gpt-3.5-turbo-instruct', {
      models: ['openai/gpt-4', 'anthropic/claude-2'],
    });

    await customModel.doGenerate({
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0]!.requestBodyJson).toStrictEqual({
      model: 'openai/gpt-3.5-turbo-instruct',
      models: ['openai/gpt-4', 'anthropic/claude-2'],
      prompt: 'Hello',
    });
  });

  it('should pass headers', async () => {
    prepareJsonResponse({ content: '' });

    const provider = createOpenRouter({
      apiKey: 'test-api-key',
      headers: {
        'Custom-Provider-Header': 'provider-header-value',
      },
    });

    await provider.completion('openai/gpt-3.5-turbo-instruct').doGenerate({
      prompt: TEST_PROMPT,
      headers: {
        'Custom-Request-Header': 'request-header-value',
      },
    });

    const call = server.calls[0]!;

    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer test-api-key',
      'content-type': 'application/json',
      'custom-provider-header': 'provider-header-value',
      'custom-request-header': 'request-header-value',
    });
    expect(call.requestUserAgent).toContain('ai-sdk/openrouter/0.0.0-test');
  });

  it('should accept auto and none tool choices without tools', async () => {
    prepareJsonResponse({ content: 'Hello, World!' });

    for (const type of ['auto', 'none'] as const) {
      const { content } = await model.doGenerate({
        prompt: TEST_PROMPT,
        toolChoice: { type },
      });
      expect(content).toStrictEqual([{ type: 'text', text: 'Hello, World!' }]);
    }
  });

  it('should reject tool choices that require a tool call', async () => {
    for (const toolChoice of [
      { type: 'required' },
      { type: 'tool', toolName: 'test' },
    ] as const) {
      await expect(
        model.doGenerate({ prompt: TEST_PROMPT, toolChoice }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    }
    expect(server.calls).toHaveLength(0);
  });

  it('should work with generateText from the AI SDK', async () => {
    // generateText always passes toolChoice: { type: 'auto' }, even without
    // tools, so the model must not reject it.
    prepareJsonResponse({ content: 'Hello, World!' });

    const result = await generateText({ model, prompt: 'Hello' });

    expect(result.text).toBe('Hello, World!');
  });
});

describe('doStream', () => {
  const server = createTestServer({
    'https://openrouter.ai/api/v1/completions': {
      response: { type: 'stream-chunks', chunks: [] },
    },
  });

  beforeAll(() => server.server.start());
  afterEach(() => server.server.reset());
  afterAll(() => server.server.stop());

  function prepareStreamResponse({
    content,
    finish_reason = 'stop',
    usage = {
      prompt_tokens: 10,
      total_tokens: 372,
      completion_tokens: 362,
    },
    logprobs = null,
  }: {
    content: string[];
    usage?: {
      prompt_tokens: number;
      total_tokens: number;
      completion_tokens: number;
      prompt_tokens_details?: {
        cached_tokens: number;
      };
      completion_tokens_details?: {
        reasoning_tokens: number;
      };
      cost?: number;
      cost_details?: {
        upstream_inference_cost: number;
      };
      is_byok?: boolean;
    };
    logprobs?: {
      tokens: string[];
      token_logprobs: number[];
      top_logprobs: Record<string, number>[];
    } | null;
    finish_reason?: string;
  }) {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: [
        ...content.map((text) => {
          return `data: {"id":"cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT","object":"text_completion","created":1711363440,"choices":[{"text":"${text}","index":0,"logprobs":null,"finish_reason":null}],"model":"openai/gpt-3.5-turbo-instruct"}\n\n`;
        }),
        `data: {"id":"cmpl-96c3yLQE1TtZCd6n6OILVmzev8M8H","object":"text_completion","created":1711363310,"choices":[{"text":"","index":0,"logprobs":${JSON.stringify(
          logprobs,
        )},"finish_reason":"${finish_reason}"}],"model":"openai/gpt-3.5-turbo-instruct"}\n\n`,
        `data: {"id":"cmpl-96c3yLQE1TtZCd6n6OILVmzev8M8H","object":"text_completion","created":1711363310,"model":"openai/gpt-3.5-turbo-instruct","usage":${JSON.stringify(
          usage,
        )},"choices":[]}\n\n`,
        'data: [DONE]\n\n',
      ],
    };
  }

  it('should stream text deltas', async () => {
    prepareStreamResponse({
      content: ['Hello', ', ', 'World!'],
      finish_reason: 'stop',
      usage: {
        prompt_tokens: 10,
        total_tokens: 372,
        completion_tokens: 362,
      },
      logprobs: TEST_LOGPROBS,
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    // note: space moved to last chunk bc of trimming
    const elements = await convertReadableStreamToArray(stream);
    expect(elements).toStrictEqual([
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT' },
      {
        type: 'text-delta',
        delta: 'Hello',
        id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT',
      },
      {
        type: 'text-delta',
        delta: ', ',
        id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT',
      },
      {
        type: 'text-delta',
        delta: 'World!',
        id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT',
      },
      {
        type: 'text-delta',
        delta: '',
        id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT',
      },
      { type: 'text-end', id: 'cmpl-96c64EdfhOw8pjFFgVpLuT8k2MtdT' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'stop' },
        providerMetadata: {
          openrouter: {
            usage: {
              promptTokens: 10,
              completionTokens: 362,
              totalTokens: 372,
            },
          },
        },
        usage: {
          inputTokens: {
            total: 10,
            noCache: 10,
            cacheRead: 0,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: 362,
            text: 362,
            reasoning: 0,
          },
          raw: {
            prompt_tokens: 10,
            completion_tokens: 362,
            total_tokens: 372,
          },
        },
      },
    ]);
  });

  it('should compute noCache and text from detail fields in doStream', async () => {
    prepareStreamResponse({
      content: ['Hello'],
      usage: {
        prompt_tokens: 100,
        total_tokens: 150,
        completion_tokens: 50,
        prompt_tokens_details: { cached_tokens: 20 },
        completion_tokens_details: { reasoning_tokens: 10 },
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const elements = (await convertReadableStreamToArray(
      stream,
    )) as LanguageModelV4StreamPart[];
    const finishChunk = elements.find(
      (
        element,
      ): element is Extract<LanguageModelV4StreamPart, { type: 'finish' }> =>
        element.type === 'finish',
    );

    expect(finishChunk?.usage?.inputTokens).toStrictEqual({
      total: 100,
      noCache: 80,
      cacheRead: 20,
      cacheWrite: undefined,
    });
    expect(finishChunk?.usage?.outputTokens).toStrictEqual({
      total: 50,
      text: 40,
      reasoning: 10,
    });
  });

  it('should include upstream inference cost when provided', async () => {
    prepareStreamResponse({
      content: ['Hello'],
      usage: {
        prompt_tokens: 5,
        total_tokens: 15,
        completion_tokens: 10,
        cost_details: {
          upstream_inference_cost: 0.0036,
        },
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const elements = (await convertReadableStreamToArray(
      stream,
    )) as LanguageModelV4StreamPart[];
    const finishChunk = elements.find(
      (
        element,
      ): element is Extract<LanguageModelV4StreamPart, { type: 'finish' }> =>
        element.type === 'finish',
    );
    const openrouterUsage = (
      finishChunk?.providerMetadata?.openrouter as {
        usage?: {
          cost?: number;
          costDetails?: { upstreamInferenceCost: number };
        };
      }
    )?.usage;
    expect(openrouterUsage?.costDetails).toStrictEqual({
      upstreamInferenceCost: 0.0036,
    });
  });

  it('should handle both normal cost and upstream inference cost in finish metadata when both are provided', async () => {
    prepareStreamResponse({
      content: ['Hello'],
      usage: {
        prompt_tokens: 5,
        total_tokens: 15,
        completion_tokens: 10,
        cost: 0.0025,
        cost_details: {
          upstream_inference_cost: 0.0036,
        },
      },
    });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const elements = (await convertReadableStreamToArray(
      stream,
    )) as LanguageModelV4StreamPart[];
    const finishChunk = elements.find(
      (
        element,
      ): element is Extract<LanguageModelV4StreamPart, { type: 'finish' }> =>
        element.type === 'finish',
    );
    const openrouterUsage = (
      finishChunk?.providerMetadata?.openrouter as {
        usage?: {
          cost?: number;
          costDetails?: { upstreamInferenceCost: number };
        };
      }
    )?.usage;
    expect(openrouterUsage?.costDetails).toStrictEqual({
      upstreamInferenceCost: 0.0036,
    });
    expect(openrouterUsage?.cost).toBe(0.0025);
  });

  it.each([
    true,
    false,
  ])('should forward is_byok: %s to finish metadata', async (isByok) => {
    prepareStreamResponse({
      content: ['Hello'],
      usage: {
        prompt_tokens: 5,
        total_tokens: 15,
        completion_tokens: 10,
        is_byok: isByok,
      },
    });

    const { stream } = await model.doStream({ prompt: TEST_PROMPT });
    const elements = (await convertReadableStreamToArray(
      stream,
    )) as LanguageModelV4StreamPart[];
    const finishChunk = elements.find((chunk) => chunk.type === 'finish');

    expect(finishChunk?.providerMetadata?.openrouter?.usage).toMatchObject({
      isByok,
    });
  });

  it('should handle error stream parts', async () => {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"error":{"message": "The server had an error processing your request. Sorry about that! You can retry your request, or contact us through our ` +
          `help center at help.openrouter.com if you keep seeing this error.","type":"server_error","param":null,"code":null}}\n\n`,
        'data: [DONE]\n\n',
      ],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    expect(await convertReadableStreamToArray(stream)).toStrictEqual([
      {
        type: 'stream-start',
        warnings: [],
      },
      {
        type: 'error',
        error: {
          message:
            'The server had an error processing your request. Sorry about that! ' +
            'You can retry your request, or contact us through our help center at ' +
            'help.openrouter.com if you keep seeing this error.',
          type: 'server_error',
          code: null,
          param: null,
        },
      },
      {
        finishReason: { unified: 'error', raw: undefined },
        providerMetadata: {
          openrouter: {
            usage: {},
          },
        },
        type: 'finish',
        usage: {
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
        },
      },
    ]);
  });

  it('should handle unparsable stream parts', async () => {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: ['data: {unparsable}\n\n', 'data: [DONE]\n\n'],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const elements = await convertReadableStreamToArray(stream);

    expect(elements.length).toBe(3);
    expect(elements[0]).toStrictEqual({ type: 'stream-start', warnings: [] });
    expect(elements[1]?.type).toBe('error');
    expect(elements[2]).toStrictEqual({
      finishReason: { unified: 'error', raw: undefined },
      providerMetadata: {
        openrouter: {
          usage: {},
        },
      },
      type: 'finish',
      usage: {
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
      },
    });
  });

  it('should pass the model and the prompt', async () => {
    prepareStreamResponse({ content: [] });

    await model.doStream({
      prompt: TEST_PROMPT,
    });

    expect(await server.calls[0]!.requestBodyJson).toStrictEqual({
      stream: true,
      stream_options: { include_usage: true },
      model: 'openai/gpt-3.5-turbo-instruct',
      prompt: 'Hello',
    });
  });

  it('should pass headers', async () => {
    prepareStreamResponse({ content: [] });

    const provider = createOpenRouter({
      apiKey: 'test-api-key',
      headers: {
        'Custom-Provider-Header': 'provider-header-value',
      },
    });

    await provider.completion('openai/gpt-3.5-turbo-instruct').doStream({
      prompt: TEST_PROMPT,
      headers: {
        'Custom-Request-Header': 'request-header-value',
      },
    });

    const call = server.calls[0]!;

    expect(call.requestHeaders).toMatchObject({
      authorization: 'Bearer test-api-key',
      'content-type': 'application/json',
      'custom-provider-header': 'provider-header-value',
      'custom-request-header': 'request-header-value',
    });
    expect(call.requestUserAgent).toContain('ai-sdk/openrouter/0.0.0-test');
  });

  it('should pass extra body', async () => {
    prepareStreamResponse({ content: [] });

    const provider = createOpenRouter({
      apiKey: 'test-api-key',
      extraBody: {
        custom_field: 'custom_value',
        providers: {
          anthropic: {
            custom_field: 'custom_value',
          },
        },
      },
    });

    await provider.completion('openai/gpt-4o').doStream({
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0]!.requestBodyJson;

    expect(requestBody).toHaveProperty('custom_field', 'custom_value');
    expect(requestBody).toHaveProperty(
      'providers.anthropic.custom_field',
      'custom_value',
    );
  });

  it('should work with streamText from the AI SDK', async () => {
    // Without text-start/text-end the AI SDK drops every delta and the
    // resulting text is empty.
    prepareStreamResponse({ content: ['Hello', ', World!'] });

    const result = streamText({ model, prompt: 'Hello' });

    expect(await result.text).toBe('Hello, World!');
  });
});

describe('includeRawChunks', () => {
  const server = createTestServer({
    'https://openrouter.ai/api/v1/completions': {
      response: { type: 'stream-chunks', chunks: [] },
    },
  });

  beforeAll(() => server.server.start());
  afterEach(() => server.server.reset());
  afterAll(() => server.server.stop());

  function prepareStreamResponse({ content }: { content: string[] }) {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: [
        ...content.map(
          (text) =>
            `data: {"id":"cmpl-test","object":"text_completion","created":1711363440,"choices":[{"text":"${text}","index":0,"logprobs":null,"finish_reason":null}],"model":"openai/gpt-3.5-turbo-instruct"}\n\n`,
        ),
        `data: {"id":"cmpl-test","object":"text_completion","created":1711363310,"choices":[{"text":"","index":0,"logprobs":null,"finish_reason":"stop"}],"model":"openai/gpt-3.5-turbo-instruct"}\n\n`,
        `data: {"id":"cmpl-test","object":"text_completion","created":1711363310,"model":"openai/gpt-3.5-turbo-instruct","usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15},"choices":[]}\n\n`,
        'data: [DONE]\n\n',
      ],
    };
  }

  it('should emit raw chunks when includeRawChunks is true', async () => {
    prepareStreamResponse({ content: ['Hello'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: true,
    });

    const elements = await convertReadableStreamToArray(stream);
    const rawChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'raw' }> =>
        chunk.type === 'raw',
    );

    expect(rawChunks.length).toBeGreaterThan(0);
    expect(rawChunks[0]).toHaveProperty('rawValue');
    expect(rawChunks[0]!.rawValue).toHaveProperty('id', 'cmpl-test');
  });

  it('should not emit raw chunks when includeRawChunks is false', async () => {
    prepareStreamResponse({ content: ['Hello'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: false,
    });

    const elements = await convertReadableStreamToArray(stream);
    const rawChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'raw' }> =>
        chunk.type === 'raw',
    );

    expect(rawChunks.length).toBe(0);
  });

  it('should not emit raw chunks when includeRawChunks is not specified', async () => {
    prepareStreamResponse({ content: ['Hello'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
    });

    const elements = await convertReadableStreamToArray(stream);
    const rawChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'raw' }> =>
        chunk.type === 'raw',
    );

    expect(rawChunks.length).toBe(0);
  });

  it('should emit raw chunks for each SSE event including usage chunk', async () => {
    prepareStreamResponse({ content: ['Hello', ' World'] });

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: true,
    });

    const elements = await convertReadableStreamToArray(stream);
    const rawChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'raw' }> =>
        chunk.type === 'raw',
    );

    // Should have raw chunks for: Hello, World, finish_reason, usage
    expect(rawChunks.length).toBe(4);
  });

  it('should emit raw chunk even when parsing fails (for debugging malformed responses)', async () => {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: ['data: {unparsable}\n\n', 'data: [DONE]\n\n'],
    };

    const { stream } = await model.doStream({
      prompt: TEST_PROMPT,
      includeRawChunks: true,
    });

    const elements = await convertReadableStreamToArray(stream);
    const rawChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'raw' }> =>
        chunk.type === 'raw',
    );
    const errorChunks = elements.filter(
      (chunk): chunk is Extract<LanguageModelV4StreamPart, { type: 'error' }> =>
        chunk.type === 'error',
    );

    // Raw chunk is emitted before error handling, useful for debugging
    expect(rawChunks.length).toBe(1);
    expect(errorChunks.length).toBe(1);
  });
});

describe('reasoning call option', () => {
  const server = createTestServer({
    'https://openrouter.ai/api/v1/completions': {
      response: {
        type: 'json-value',
        body: {
          id: 'cmpl-test',
          object: 'text_completion',
          created: 1711363706,
          model: 'openai/gpt-3.5-turbo-instruct',
          choices: [{ index: 0, text: 'Hello!', finish_reason: 'stop' }],
        },
      },
    },
  });

  beforeAll(() => server.server.start());
  afterEach(() => server.server.reset());
  afterAll(() => server.server.stop());

  it('maps call-level reasoning to reasoning.effort, keeping model-level exclude', async () => {
    await provider
      .completion('openai/gpt-3.5-turbo-instruct', {
        reasoning: { effort: 'high', exclude: true },
      })
      .doGenerate({ prompt: TEST_PROMPT, reasoning: 'medium' });

    expect(await server.calls[0]!.requestBodyJson).toStrictEqual({
      model: 'openai/gpt-3.5-turbo-instruct',
      prompt: 'Hello',
      reasoning: { exclude: true, effort: 'medium' },
    });
  });
});

describe('provider routing merge', () => {
  const server = createTestServer({
    'https://openrouter.ai/api/v1/completions': {
      response: {
        type: 'json-value',
        body: {
          id: 'cmpl-provider-merge',
          object: 'text_completion',
          created: 1711363706,
          model: 'openai/gpt-3.5-turbo-instruct',
          choices: [
            { text: 'Hi', index: 0, logprobs: null, finish_reason: 'stop' },
          ],
          usage: { prompt_tokens: 1, total_tokens: 2, completion_tokens: 1 },
        },
      },
    },
  });

  beforeAll(() => server.server.start());
  afterEach(() => server.server.reset());
  afterAll(() => server.server.stop());

  function useStreamResponse() {
    server.urls['https://openrouter.ai/api/v1/completions']!.response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"id":"cmpl-provider-merge","object":"text_completion","created":1711363706,"model":"openai/gpt-3.5-turbo-instruct","choices":[{"text":"Hi","index":0,"logprobs":null,"finish_reason":"stop"}]}\n\n`,
        'data: [DONE]\n\n',
      ],
    };
  }

  for (const mode of ['doGenerate', 'doStream'] as const) {
    async function call(
      completionModel: ReturnType<typeof provider.completion>,
      providerOptions?: SharedV4ProviderOptions,
    ) {
      if (mode === 'doStream') {
        useStreamResponse();
        const { stream } = await completionModel.doStream({
          prompt: TEST_PROMPT,
          providerOptions,
        });
        await convertReadableStreamToArray(stream);
      } else {
        await completionModel.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions,
        });
      }
      return (await server.calls[0]!.requestBodyJson) as Record<
        string,
        unknown
      >;
    }

    describe(mode, () => {
      it('merges in precedence order config.extraBody < settings.extraBody < runtime', async () => {
        const customProvider = createOpenRouter({
          apiKey: 'test-api-key',
          extraBody: {
            provider: { order: ['openai'], sort: 'latency' },
          },
        });

        const body = await call(
          customProvider.completion('openai/gpt-3.5-turbo-instruct', {
            extraBody: { provider: { sort: 'price', allow_fallbacks: false } },
          }),
          { openrouter: { provider: { order: ['azure'] } } },
        );

        expect(body.provider).toStrictEqual({
          order: ['azure'],
          sort: 'price',
          allow_fallbacks: false,
        });
      });

      it('passes runtime-only provider unchanged', async () => {
        const body = await call(model, {
          openrouter: { provider: { order: ['openai'] } },
        });
        expect(body.provider).toStrictEqual({ order: ['openai'] });
      });

      it('omits provider when none is configured', async () => {
        const body = await call(model);
        expect(body).not.toHaveProperty('provider');
      });

      it('clears all provider routing when runtime provider is null', async () => {
        const customProvider = createOpenRouter({
          apiKey: 'test-api-key',
          extraBody: { provider: { order: ['openai'] } },
        });

        const body = await call(
          customProvider.completion('openai/gpt-3.5-turbo-instruct', {
            extraBody: { provider: { sort: 'price' } },
          }),
          { openrouter: { provider: null } },
        );
        expect(body).not.toHaveProperty('provider');
      });

      it('does not leak a non-object extraBody provider into the body', async () => {
        const body = await call(
          provider.completion('openai/gpt-3.5-turbo-instruct', {
            extraBody: { provider: null },
          }),
        );
        expect(body).not.toHaveProperty('provider');
      });
    });
  }
});
