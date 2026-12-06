---
'@openrouter/ai-sdk-provider': patch
---

Report the OpenRouter response id and model id from completion models. `doGenerate` now returns `response.id` and `response.modelId`, and `doStream` emits `response-metadata` parts, matching the chat model.
