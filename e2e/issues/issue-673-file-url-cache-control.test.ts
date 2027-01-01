/**
 * Regression test for GitHub issue #673
 * https://github.com/OpenRouterTeam/ai-sdk-provider/issues/673
 *
 * Issue: `cacheControl` on a file part was dropped when the file was given as
 * an http(s) URL. The same file as base64 data, and an image given as a URL,
 * kept it, so a large PDF that should be cached was billed in full on every
 * request.
 *
 * The first test captures the request body the provider sends and checks that
 * the URL file part carries `cache_control`. It stops at the fetch, so it needs
 * no API key and makes no network call.
 *
 * The second test calls the live API (needs OPENROUTER_API_KEY) to check that
 * the API honours `cache_control` on a URL file: the same request sent twice
 * reads the PDF from cache the second time, and without `cacheControl` it
 * does not.
 */
import { generateText } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { createOpenRouter } from '@/src';

vi.setConfig({
  testTimeout: 180_000,
});

const PDF_URL = 'https://bitcoin.org/bitcoin.pdf';

interface OpenRouterUsageMetadata {
  promptTokens?: number;
  promptTokensDetails?: { cachedTokens?: number };
}

function createCapturingOpenRouter() {
  const bodies: Array<Record<string, unknown>> = [];
  const openrouter = createOpenRouter({
    apiKey: 'test-key',
    fetch: async (_input, init) => {
      if (typeof init?.body === 'string') {
        bodies.push(JSON.parse(init.body));
      }
      throw new Error('request captured');
    },
  });
  return { openrouter, bodies };
}

describe('Issue #673: cacheControl on a file part given as a URL', () => {
  it('sends cache_control on the URL file part', async () => {
    const { openrouter, bodies } = createCapturingOpenRouter();

    await expect(
      generateText({
        model: openrouter('anthropic/claude-haiku-4.5'),
        maxRetries: 0,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Summarize this report.' },
              {
                type: 'file',
                mediaType: 'application/pdf',
                filename: 'report.pdf',
                data: new URL('https://example.com/report.pdf'),
                providerOptions: {
                  openrouter: { cacheControl: { type: 'ephemeral' } },
                },
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow();

    const messages = bodies[0]?.messages as Array<{ content: unknown }>;
    expect(messages[0]?.content).toContainEqual({
      type: 'file',
      file: {
        filename: 'report.pdf',
        file_data: 'https://example.com/report.pdf',
      },
      cache_control: { type: 'ephemeral' },
    });
  });

  describe.skipIf(!process.env.OPENROUTER_API_KEY)('live API', () => {
    const openrouter = createOpenRouter({
      apiKey: process.env.OPENROUTER_API_KEY,
      baseUrl: `${process.env.OPENROUTER_API_BASE ?? 'https://openrouter.ai'}/api/v1`,
    });
    // Pin to Anthropic so both requests hit the same cache.
    const model = openrouter('anthropic/claude-haiku-4.5', {
      provider: { order: ['anthropic'], allow_fallbacks: false },
    });

    async function askAboutPdf(withCacheControl: boolean) {
      const response = await generateText({
        model,
        maxOutputTokens: 20,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'application/pdf',
                filename: 'bitcoin.pdf',
                data: new URL(PDF_URL),
                ...(withCacheControl && {
                  providerOptions: {
                    openrouter: { cacheControl: { type: 'ephemeral' } },
                  },
                }),
              },
              {
                type: 'text',
                text: 'What is the title of this paper? Answer in a few words.',
              },
            ],
          },
        ],
      });
      const usage = (
        response.providerMetadata?.openrouter as
          | { usage?: OpenRouterUsageMetadata }
          | undefined
      )?.usage;
      return {
        promptTokens: usage?.promptTokens ?? 0,
        cachedTokens: usage?.promptTokensDetails?.cachedTokens ?? 0,
      };
    }

    it('does not read the PDF from cache without cacheControl', async () => {
      const first = await askAboutPdf(false);
      const second = await askAboutPdf(false);
      console.log('Without cacheControl:', { first, second });

      expect(second.cachedTokens).toBe(0);
    });

    it('reads the PDF from cache on the second request with cacheControl', async () => {
      const first = await askAboutPdf(true);
      const second = await askAboutPdf(true);
      console.log('With cacheControl:', { first, second });

      expect(second.promptTokens).toBeGreaterThan(0);
      expect(second.cachedTokens).toBeGreaterThan(0);
    });
  });
});
