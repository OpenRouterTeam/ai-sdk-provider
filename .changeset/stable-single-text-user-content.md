---
'@openrouter/ai-sdk-provider': patch
---

fix(chat): send a user message with one text part as a content block, not a string, whenever any message in the prompt uses `cache_control`. Before, the same message was an array while it carried the breakpoint and a string once the breakpoint moved on, which can change how Anthropic merges adjacent user messages and miss the cache. Requests that do not use `cache_control` are unchanged.
