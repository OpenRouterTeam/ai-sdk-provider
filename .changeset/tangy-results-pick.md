---
'@openrouter/ai-sdk-provider': patch
---

Match streamed tool arguments by call ID when parallel calls interleave without an index. This prevents missing function name errors and extra tool calls.
