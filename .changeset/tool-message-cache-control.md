---
'@openrouter/ai-sdk-provider': patch
---

Apply message-level `cacheControl` on a tool message only to its last tool result instead of copying it onto every parallel tool result, so a message with several results no longer spends one cache breakpoint per result (Anthropic allows four). A tool result's own `cacheControl` (for example a `1h` ttl) now wins over the message-level value, consistent with user message parts.
