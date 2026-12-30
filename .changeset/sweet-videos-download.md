---
'@openrouter/ai-sdk-provider': patch
---

Download authenticated video outputs before returning them to AI SDK Core.

The provider now downloads generated video content itself (sending only the API key, and only to the configured OpenRouter origin) and returns the bytes, so the AI SDK `download` option of `experimental_generateVideo` no longer applies to OpenRouter videos. Use the `maxDownloadBytes` video model setting (default 2 GiB) in place of the `maxBytes` limit of `createDownload`.
