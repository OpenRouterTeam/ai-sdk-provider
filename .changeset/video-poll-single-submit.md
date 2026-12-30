---
'@openrouter/ai-sdk-provider': patch
---

Stop `experimental_generateVideo` from submitting, and paying for, the same video again when a status check fails or polling times out. A status check that fails with a retryable error is repeated until `maxPollTimeMs`. The timeout error is no longer retryable and includes the job ID. Aborting the call now ends the wait between status checks immediately.
