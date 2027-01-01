---
'@openrouter/ai-sdk-provider': patch
---

Keep part-level `cacheControl` on user file parts given as an http(s) URL. It was dropped for URL files while base64 files and image URLs kept it (#673).
