/**
 * Regression test for GitHub issue #656
 * https://github.com/OpenRouterTeam/ai-sdk-provider/issues/656
 *
 * A single-text user message switched from an array to a string when the
 * cache breakpoint moved to a tool result. Check both outgoing request bodies.
 */
import { generateText, stepCountIs, tool } from 'ai';
import { expect, it } from 'vitest';
import { z } from 'zod/v4';
import { createOpenRouter } from '@/src';

it('keeps adjacent user blocks stable when a tool result takes the breakpoint', async () => {
  const requests: unknown[] = [];
  const lookup = {
    id: 'call-1',
    type: 'function',
    function: { name: 'lookup', arguments: '{}' },
  };
  const openrouter = createOpenRouter({
    apiKey: 'test',
    fetch: async (_, init) => {
      requests.push(JSON.parse(String(init?.body)).messages);
      const first = requests.length === 1;
      return Response.json({
        choices: [
          {
            message: first
              ? { role: 'assistant', content: null, tool_calls: [lookup] }
              : { role: 'assistant', content: 'Done' },
            finish_reason: first ? 'tool_calls' : 'stop',
          },
        ],
      });
    },
  });
  const cacheControl = { type: 'ephemeral' };
  await generateText({
    model: openrouter('test/model'),
    messages: [
      { role: 'user', content: 'Context' },
      { role: 'user', content: 'Request' },
    ],
    tools: {
      lookup: tool({
        inputSchema: z.object({}),
        execute: async () => 'Result',
      }),
    },
    stopWhen: stepCountIs(2),
    prepareStep: ({ messages }) => ({
      messages: messages.map((message, index) => ({
        ...message,
        providerOptions:
          index === messages.length - 1
            ? { openrouter: { cacheControl } }
            : undefined,
      })),
    }),
  });

  const context = {
    role: 'user',
    content: [{ type: 'text', text: 'Context' }],
  };
  const request = { type: 'text', text: 'Request' };
  expect(requests).toStrictEqual([
    [
      context,
      { role: 'user', content: [{ ...request, cache_control: cacheControl }] },
    ],
    [
      context,
      { role: 'user', content: [request] },
      expect.objectContaining({ role: 'assistant', tool_calls: [lookup] }),
      expect.objectContaining({
        role: 'tool',
        tool_call_id: lookup.id,
        cache_control: cacheControl,
      }),
    ],
  ]);
});
