/**
 * Regression test for GitHub issue #666
 * https://github.com/OpenRouterTeam/ai-sdk-provider/issues/666
 *
 * Reported error: a `Date` in tool call arguments is sent back to the model
 * as `{}`
 *
 * This test verifies that when a tool's input schema turns a string into a
 * `Date`, the next request contains the date as an ISO string. It uses a
 * mocked `fetch`.
 */
import { generateText, isStepCount, tool } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { createOpenRouter } from '@/src';

function chatResponse(message: Record<string, unknown>, finishReason: string) {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-666',
      model: 'openai/gpt-4o-mini',
      choices: [{ index: 0, finish_reason: finishReason, message }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { headers: { 'content-type': 'application/json' } },
  );
}

describe('Issue #666: Date in tool call arguments', () => {
  it('should send the date back as an ISO string', async () => {
    const bodies: string[] = [];
    const openrouter = createOpenRouter({
      apiKey: 'test-api-key',
      fetch: async (_input, init) => {
        bodies.push(String(init?.body));
        return bodies.length === 1
          ? chatResponse(
              {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_666',
                    type: 'function',
                    function: {
                      name: 'book',
                      arguments: '{"when":"2026-03-05T10:00:00Z"}',
                    },
                  },
                ],
              },
              'tool_calls',
            )
          : chatResponse({ role: 'assistant', content: 'Booked.' }, 'stop');
      },
    });

    await generateText({
      model: openrouter('openai/gpt-4o-mini'),
      prompt: 'Book it.',
      stopWhen: isStepCount(2),
      tools: {
        book: tool({
          inputSchema: z.object({
            when: z.iso.datetime().transform((value) => new Date(value)),
          }),
          execute: async () => 'ok',
        }),
      },
    });

    expect(bodies).toHaveLength(2);
    expect(JSON.parse(bodies[1]!)).toMatchObject({
      messages: [
        { role: 'user' },
        {
          role: 'assistant',
          tool_calls: [
            {
              function: { arguments: '{"when":"2026-03-05T10:00:00.000Z"}' },
            },
          ],
        },
        { role: 'tool' },
      ],
    });
  });
});
