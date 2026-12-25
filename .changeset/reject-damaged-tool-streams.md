---
'@openrouter/ai-sdk-provider': patch
---

Prevent streamed chat tool calls from executing with missing arguments after a chunk fails parsing or validation. Keep the error finish reason and continue collecting usage.
