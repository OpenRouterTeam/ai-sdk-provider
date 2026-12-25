---
'@openrouter/ai-sdk-provider': patch
---

Return batch embeddings in input order when the response includes indices. Reject invalid or duplicate indices to avoid pairing vectors with the wrong inputs.
