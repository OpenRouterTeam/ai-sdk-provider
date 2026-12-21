/**
 * Regression test for GitHub issue #656
 * https://github.com/OpenRouterTeam/ai-sdk-provider/issues/656
 *
 * Reported behavior: a user message with exactly one text part is sent as an
 * array when `cache_control` is set on it and as a string when it is not, so
 * the same message changes shape when the cache breakpoint moves forward in
 * a multi-step tool loop.
 *
 * This test verifies that such a message keeps the same content in both
 * steps.
 */
import type { LanguageModelV4Prompt } from '@ai-sdk/provider';

import { describe, expect, it } from 'vitest';
import { convertToOpenRouterChatMessages } from '@/src/chat/convert-to-openrouter-chat-messages';

const ephemeral = { type: 'ephemeral' } as const;
const cacheControl = { openrouter: { cacheControl: ephemeral } };

const context: LanguageModelV4Prompt[number] = {
  role: 'user',
  content: [{ type: 'text', text: 'context' }],
};
const request: LanguageModelV4Prompt[number] = {
  role: 'user',
  content: [{ type: 'text', text: 'request' }],
};

describe('Issue #656: single-text user message shape', () => {
  it('keeps user message content the same when the breakpoint moves to a later message', () => {
    // Step 1: the breakpoint is on the last user message.
    const step1 = convertToOpenRouterChatMessages([
      context,
      { ...request, providerOptions: cacheControl },
    ]);
    // Step 2: the breakpoint has moved to the last tool result.
    const step2 = convertToOpenRouterChatMessages([
      context,
      request,
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'lookup',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'lookup',
            output: { type: 'text', value: 'ok' },
          },
        ],
        providerOptions: cacheControl,
      },
    ]);

    expect(step1[0]?.content).toEqual([{ type: 'text', text: 'context' }]);
    expect(step2[0]?.content).toEqual(step1[0]?.content);
    expect(step1[1]?.content).toEqual([
      { type: 'text', text: 'request', cache_control: ephemeral },
    ]);
    expect(step2[1]?.content).toEqual([{ type: 'text', text: 'request' }]);
  });

  it('still sends a single text part as a string when no message uses cache_control', () => {
    const result = convertToOpenRouterChatMessages([context, request]);

    expect(result).toEqual([
      { role: 'user', content: 'context' },
      { role: 'user', content: 'request' },
    ]);
  });
});
