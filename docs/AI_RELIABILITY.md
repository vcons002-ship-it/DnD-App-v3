# AI fallback and recovery

Settings now offers Local first (Ollama, Gemini backup) and Gemini first (local
backup). Existing local-mode settings use the new fallback behavior after update.
A configured Gemini API key is required for cloud backup. All in-app text and
JSON workflows share this routing, including rules, recaps, creature dialogue,
sheets, creatures and appearance, spells, items, and shop inventory.

The API transport retries connection failures, timeouts, and HTTP 408, 429, 500,
502, 503, and 504, with three total attempts separated by 1 and 2 seconds.
Authentication and other permanent errors are not retried. Cancellation prevents
subsequent retries and fallback. Empty or unparsable local JSON also falls back;
this does not replace each feature's domain-specific validation of generated stats.

Authenticated DMs receive operational toasts and a durable DM-only chat record
for fallback, retry, recovery, and final failure. Notices are app-wide backend
status and do not include prompts, raw errors, API keys, or hidden creature data.
Normal successful local requests do not add status chatter.

Token art, maps, decals, and new miniature reference art try the Gemini image API
first and use local ComfyUI as a backup. The default Image API model is
`gemini-nano-banana-3` (Nano Banana 3). Configure a model in Settings or with
`GEMINI_IMAGE_MODEL`. ComfyUI workflows and LoRAs apply to local generation.
Map analysis masks and edits to supplied miniature reference art use the image
API directly. Mesh generation still runs separately.

Image API request format follows Google's documentation:
https://ai.google.dev/gemini-api/docs/generate-content/image-generation

Validation uses simulated backend failures and image responses, without spending
API quota. This verifies routing, retries, cancellation and delivery, not current
API-key eligibility or cloud model availability.
