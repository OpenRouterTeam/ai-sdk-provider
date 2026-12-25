import type { OpenRouterVideoSettings } from '../types/openrouter-video-settings';

import { experimental_generateVideo as generateVideo } from 'ai';
import { describe, expect, it } from 'vitest';
import { createOpenRouter } from '../provider';
import { OpenRouterVideoModel } from './index';

function createSubmitResponse(jobId: string) {
  return {
    id: jobId,
    generation_id: 'gen-test-123',
    polling_url: `/api/v1/videos/${jobId}`,
    status: 'pending',
  };
}

function createPollResponse(
  jobId: string,
  status: string,
  options?: {
    unsigned_urls?: string[];
    error?: string;
    usage?: { cost?: number; is_byok?: boolean };
  },
) {
  return {
    id: jobId,
    generation_id: 'gen-test-123',
    polling_url: `/api/v1/videos/${jobId}`,
    status,
    ...(options?.unsigned_urls && { unsigned_urls: options.unsigned_urls }),
    ...(options?.error && { error: options.error }),
    ...(options?.usage && { usage: options.usage }),
  };
}

function createMockFetchSequence(responses: Array<Record<string, unknown>>) {
  let callIndex = 0;
  return async (): Promise<Response> => {
    const response = responses[callIndex]!;
    callIndex++;
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

function createCapturingMockFetch(responses: Array<Record<string, unknown>>) {
  let callIndex = 0;
  const capturedRequests: Array<{
    url: string;
    method: string;
    body: Record<string, unknown> | undefined;
  }> = [];

  const fetch = async (
    url: URL | RequestInfo,
    init?: RequestInit,
  ): Promise<Response> => {
    const bodyText = init?.body as string | undefined;
    capturedRequests.push({
      url: url.toString(),
      method: init?.method ?? 'POST',
      body: bodyText ? JSON.parse(bodyText) : undefined,
    });
    const response = responses[callIndex]!;
    callIndex++;
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  return { fetch, capturedRequests };
}

describe('OpenRouterVideoModel', () => {
  describe('provider methods', () => {
    it('should expose videoModel method', () => {
      const provider = createOpenRouter({ apiKey: 'test-key' });
      expect(typeof provider.videoModel).toBe('function');
    });

    it('should create a video model instance', () => {
      const provider = createOpenRouter({ apiKey: 'test-key' });
      const model = provider.videoModel('google/veo-3.1');
      expect(model).toBeInstanceOf(OpenRouterVideoModel);
      expect(model.modelId).toBe('google/veo-3.1');
      expect(model.provider).toBe('openrouter');
      expect(model.specificationVersion).toBe('v4');
    });

    it('should have maxVideosPerCall set to 1', () => {
      const provider = createOpenRouter({ apiKey: 'test-key' });
      const model = provider.videoModel('google/veo-3.1');
      expect(model.maxVideosPerCall).toBe(1);
    });
  });

  describe('doGenerate', () => {
    it('should submit and poll until complete, returning video URLs', async () => {
      const jobId = 'job-test-123';
      const videoUrl = 'https://storage.example.com/video.mp4';

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'pending'),
          createPollResponse(jobId, 'completed', {
            unsigned_urls: [videoUrl],
            usage: { cost: 0.5 },
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      const result = await model.doGenerate({
        prompt: 'A cat playing piano',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(result.videos).toHaveLength(1);
      expect(result.videos[0]).toEqual({
        type: 'url',
        url: videoUrl,
        mediaType: 'video/mp4',
      });
      expect(result.warnings).toEqual([]);
      expect(result.response.modelId).toBe('google/veo-3.1');
    });

    it('should pass prompt, aspect_ratio, duration, and seed in the request body', async () => {
      const jobId = 'job-test-456';
      const mock = createCapturingMockFetch([
        createSubmitResponse(jobId),
        createPollResponse(jobId, 'completed', {
          unsigned_urls: ['https://example.com/video.mp4'],
        }),
      ]);

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: mock.fetch,
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      await model.doGenerate({
        prompt: 'Mountain landscape at sunset',
        n: 1,
        aspectRatio: '16:9',
        resolution: '1280x720',
        duration: 8,
        fps: undefined,
        seed: 42,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      const submitRequest = mock.capturedRequests[0]!;
      expect(submitRequest.body?.model).toBe('google/veo-3.1');
      expect(submitRequest.body?.prompt).toBe('Mountain landscape at sunset');
      expect(submitRequest.body?.aspect_ratio).toBe('16:9');
      expect(submitRequest.body?.size).toBe('1280x720');
      expect(submitRequest.body?.duration).toBe(8);
      expect(submitRequest.body?.seed).toBe(42);
    });

    it('should pass generate_audio from settings', async () => {
      const jobId = 'job-test-audio';
      const mock = createCapturingMockFetch([
        createSubmitResponse(jobId),
        createPollResponse(jobId, 'completed', {
          unsigned_urls: ['https://example.com/video.mp4'],
        }),
      ]);

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: mock.fetch,
      });
      const model = provider.videoModel('google/veo-3.1', {
        generateAudio: true,
        pollIntervalMs: 10,
      });

      await model.doGenerate({
        prompt: 'A cat',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(mock.capturedRequests[0]!.body?.generate_audio).toBe(true);
    });

    it('should pass provider options via providerOptions.openrouter', async () => {
      const jobId = 'job-test-routing';
      const mock = createCapturingMockFetch([
        createSubmitResponse(jobId),
        createPollResponse(jobId, 'completed', {
          unsigned_urls: ['https://example.com/video.mp4'],
        }),
      ]);

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: mock.fetch,
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      await model.doGenerate({
        prompt: 'A cat',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {
          openrouter: {
            provider: {
              options: {
                'google-vertex': {
                  output_config: { effort: 'low' },
                },
              },
            },
          },
        },
      });

      expect(mock.capturedRequests[0]!.body?.provider).toEqual({
        options: {
          'google-vertex': {
            output_config: { effort: 'low' },
          },
        },
      });
    });

    it('should convert image input to frame_images', async () => {
      const jobId = 'job-test-image';
      const mock = createCapturingMockFetch([
        createSubmitResponse(jobId),
        createPollResponse(jobId, 'completed', {
          unsigned_urls: ['https://example.com/video.mp4'],
        }),
      ]);

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: mock.fetch,
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      await model.doGenerate({
        prompt: 'Animate this image',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: {
          type: 'url',
          url: 'https://example.com/first-frame.png',
        },
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      const body = mock.capturedRequests[0]!.body;
      expect(body?.frame_images).toEqual([
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/first-frame.png' },
          frame_type: 'first_frame',
        },
      ]);
    });

    it('should return warning when n > 1', async () => {
      const jobId = 'job-test-n';
      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'completed', {
            unsigned_urls: ['https://example.com/video.mp4'],
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      const result = await model.doGenerate({
        prompt: 'A cat',
        n: 3,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'n > 1',
        details:
          'OpenRouter video generation returns 1 video per call. Requested 3 videos.',
      });
    });

    it('should throw when video generation fails', async () => {
      const jobId = 'job-test-fail';
      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'failed', {
            error: 'Content policy violation',
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      await expect(
        model.doGenerate({
          prompt: 'Something',
          n: 1,
          aspectRatio: undefined,
          resolution: undefined,
          duration: undefined,
          fps: undefined,
          seed: undefined,
          image: undefined,
          frameImages: undefined,
          inputReferences: undefined,
          generateAudio: undefined,
          providerOptions: {},
        }),
      ).rejects.toThrow('Content policy violation');
    });

    it('should throw on timeout', async () => {
      const jobId = 'job-test-timeout';

      let callCount = 0;
      const fetchThatNeverCompletes = async (): Promise<Response> => {
        callCount++;
        const response =
          callCount === 1
            ? createSubmitResponse(jobId)
            : createPollResponse(jobId, 'pending');
        return new Response(JSON.stringify(response), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      };

      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: fetchThatNeverCompletes,
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
        maxPollTimeMs: 50,
      });

      await expect(
        model.doGenerate({
          prompt: 'A cat',
          n: 1,
          aspectRatio: undefined,
          resolution: undefined,
          duration: undefined,
          fps: undefined,
          seed: undefined,
          image: undefined,
          frameImages: undefined,
          inputReferences: undefined,
          generateAudio: undefined,
          providerOptions: {},
        }),
      ).rejects.toThrow(/timed out/);
    });

    // `generateVideo` retries `doGenerate` on retryable errors, and every
    // `doGenerate` submits a new paid job.
    describe('after the job is submitted', () => {
      const jobId = 'job-test-submitted';
      const videoBytes = new Uint8Array([0, 1, 2, 3]);

      const respond = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      const pending = () => respond(createPollResponse(jobId, 'pending'));
      const completed = () =>
        respond(
          createPollResponse(jobId, 'completed', {
            unsigned_urls: ['https://example.com/video.mp4'],
          }),
        );
      const failWith = (status: number) => () =>
        respond({ error: { message: 'Poll failed', code: status } }, status);
      const loseConnection = () => {
        throw new TypeError('fetch failed', {
          cause: new Error('read ECONNRESET'),
        });
      };

      // Answers the status checks in order, repeating the last answer.
      function run(
        statusChecks: Array<() => Response>,
        settings?: OpenRouterVideoSettings,
        abortSignal?: AbortSignal,
      ) {
        const calls = { submit: 0, poll: 0 };
        const provider = createOpenRouter({
          apiKey: 'test-key',
          fetch: async (url, init) => {
            if (init?.method === 'POST') {
              calls.submit++;
              return respond(createSubmitResponse(jobId));
            }
            if (url.toString().endsWith(`/videos/${jobId}`)) {
              const index = Math.min(calls.poll++, statusChecks.length - 1);
              return statusChecks[index]!();
            }
            return new Response(videoBytes);
          },
        });
        const result = generateVideo({
          model: provider.videoModel('google/veo-3.1', {
            pollIntervalMs: 10,
            ...settings,
          }),
          prompt: 'A cat',
          abortSignal,
          download: async () => ({ data: videoBytes, mediaType: 'video/mp4' }),
        });
        return { calls, result };
      }

      it.each([
        ['a 502', failWith(502)],
        ['a 429', failWith(429)],
        ['a lost connection', loseConnection],
      ])('should keep polling the same job after %s', async (_, statusCheck) => {
        const { calls, result } = run([statusCheck, pending, completed]);

        expect((await result).video.uint8Array).toEqual(videoBytes);
        expect(calls).toEqual({ submit: 1, poll: 3 });
      });

      it.each([
        ['the job is pending', pending, undefined],
        ['status checks fail', failWith(503), 503],
      ])('should not submit another job when polling times out while %s', async (_, statusCheck, causeStatusCode) => {
        const { calls, result } = run([statusCheck], { maxPollTimeMs: 50 });

        const error = await result.catch((error) => error);
        expect(calls.submit).toBe(1);
        expect(error.message).toContain(jobId);
        expect(error.isRetryable).toBe(false);
        expect(error.cause?.statusCode).toBe(causeStatusCode);
      });

      it('should stop at a status check that cannot succeed', async () => {
        const { calls, result } = run([failWith(401)]);

        await expect(result).rejects.toMatchObject({
          statusCode: 401,
          isRetryable: false,
        });
        expect(calls).toEqual({ submit: 1, poll: 1 });
      });

      it('should stop waiting as soon as the call is aborted', async () => {
        const controller = new AbortController();
        const reason = new Error('Cancelled by the user');
        const { calls, result } = run(
          [pending],
          { pollIntervalMs: 60_000 },
          controller.signal,
        );
        setTimeout(() => controller.abort(reason), 10);

        await expect(result).rejects.toBe(reason);
        expect(calls).toEqual({ submit: 1, poll: 0 });
      });
    });

    it('should include provider metadata with generation_id and cost', async () => {
      const jobId = 'job-test-metadata';
      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'completed', {
            unsigned_urls: ['https://example.com/video.mp4'],
            usage: { cost: 1.25 },
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      const result = await model.doGenerate({
        prompt: 'A cat',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(result.providerMetadata).toEqual({
        openrouter: {
          generationId: 'gen-test-123',
          cost: 1.25,
        },
      });
    });

    it('should handle response with empty unsigned_urls', async () => {
      const jobId = 'job-test-empty';
      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'completed', {
            unsigned_urls: [],
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      const result = await model.doGenerate({
        prompt: 'A cat',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(result.videos).toEqual([]);
    });

    it('should handle multiple video URLs', async () => {
      const jobId = 'job-test-multi';
      const provider = createOpenRouter({
        apiKey: 'test-key',
        fetch: createMockFetchSequence([
          createSubmitResponse(jobId),
          createPollResponse(jobId, 'completed', {
            unsigned_urls: [
              'https://example.com/video1.mp4',
              'https://example.com/video2.mp4',
            ],
          }),
        ]),
      });
      const model = provider.videoModel('google/veo-3.1', {
        pollIntervalMs: 10,
      });

      const result = await model.doGenerate({
        prompt: 'A cat',
        n: 1,
        aspectRatio: undefined,
        resolution: undefined,
        duration: undefined,
        fps: undefined,
        seed: undefined,
        image: undefined,
        frameImages: undefined,
        inputReferences: undefined,
        generateAudio: undefined,
        providerOptions: {},
      });

      expect(result.videos).toHaveLength(2);
      expect(result.videos[0]).toEqual({
        type: 'url',
        url: 'https://example.com/video1.mp4',
        mediaType: 'video/mp4',
      });
      expect(result.videos[1]).toEqual({
        type: 'url',
        url: 'https://example.com/video2.mp4',
        mediaType: 'video/mp4',
      });
    });
  });
});
