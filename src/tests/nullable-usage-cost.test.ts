import type { LanguageModelV4Prompt } from '@ai-sdk/provider';

import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { describe, expect, it } from 'vitest';
import { createOpenRouter } from '../provider';

const prompt: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
];
const usage = {
  prompt_tokens: 10,
  completion_tokens: 2,
  total_tokens: 12,
  cost: null,
};
const expectedUsage = {
  promptTokens: 10,
  completionTokens: 2,
  totalTokens: 12,
};

describe.each([
  'chat',
  'completion',
] as const)('%s with null usage.cost', (kind) => {
  it('returns the generated text and token counts', async () => {
    const choice =
      kind === 'chat'
        ? { message: { role: 'assistant', content: 'Hello' } }
        : { text: 'Hello' };
    const provider = createOpenRouter({
      apiKey: 'test',
      fetch: async () => Response.json({ choices: [choice], usage }),
    });

    const result = await provider[kind]('test-model').doGenerate({ prompt });

    expect(result.content).toMatchObject([{ type: 'text', text: 'Hello' }]);
    expect(result.usage.raw).toStrictEqual(usage);
    expect(result.providerMetadata?.openrouter?.usage).toStrictEqual(
      expectedUsage,
    );
  });

  it('keeps the stop reason and token counts after a final usage chunk', async () => {
    const choice = kind === 'chat' ? { delta: {} } : { text: '' };
    const stop = { choices: [{ ...choice, finish_reason: 'stop' }] };
    const provider = createOpenRouter({
      apiKey: 'test',
      fetch: async () =>
        new Response(
          `data: ${JSON.stringify(stop)}\n\n` +
            `data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]\n\n`,
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    });

    const { stream } = await provider[kind]('test-model').doStream({ prompt });
    const parts = await convertReadableStreamToArray(stream);
    const finish = parts.find((part) => part.type === 'finish');

    expect(parts.some((part) => part.type === 'error')).toBe(false);
    expect(finish?.finishReason.unified).toBe('stop');
    expect(finish?.usage.raw).toStrictEqual(usage);
    expect(finish?.providerMetadata?.openrouter?.usage).toStrictEqual(
      expectedUsage,
    );
  });
});
