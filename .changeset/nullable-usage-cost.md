---
'@openrouter/ai-sdk-provider': patch
---

Accept `usage.cost: null` in chat and text completion responses so generation succeeds and the final streaming chunk retains token counts.
