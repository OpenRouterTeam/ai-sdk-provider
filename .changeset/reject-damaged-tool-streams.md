---
'@openrouter/ai-sdk-provider': patch
---

Prevent tool calls from being emitted when a rejected chat stream chunk could have changed their arguments. Preserve text-only finish reasons and completed calls when a trailing usage report fails validation.
