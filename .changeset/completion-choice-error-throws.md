---
'@openrouter/ai-sdk-provider': patch
---

Throw an `APICallError` when a non-streaming completion response reports a provider failure on the choice (`choices[0].error`, sent with HTTP 200 and `finish_reason: "error"`), as the chat model already does. Before, the partial text was returned as a successful result. The error has `statusCode: 200`, the API's error object in `data`, and the full response, including any partial output, in `responseBody`.
