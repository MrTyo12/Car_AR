# Project memory

## Product intent & audience

- Full-stack dashboard for tracking maintenance and DIY projects tailored to a 2020 Dodge Charger Scat Pack Widebody.
- Features: project wizards with torque specs, cost comparison calculators, parts inventory sourcing, video tutorials, persistent data storage.
- Audience: owner/operator performing their own maintenance and modifications.

## Brand personality & voice

- Practical, automotive-focused, enthusiast-oriented.
- Technical accuracy valued (torque specs, part numbers, exact error messages).

## Visual design & UX direction

- React + Tailwind CSS dashboard layout; vite-react framework.
- Uses `lucide-react` for icons; imports via `@/` path alias → `src/`.
- Modals used for AI-assisted flows (e.g., "Generate Project with Gemini" modal with "Generate & Save" action).
- Error UX prefers surfacing the exact server-supplied reason over generic fallbacks.

## Decisions, constraints & rationale

- Backend: Supabase (auth, persistent storage, Edge Functions).
- Edge Function `ar-gemini` exposes `generate-project` and `ask` routes; invoked via `supabase.functions.invoke('ar-gemini/generate-project', ...)`.
- Gemini API key read from Supabase secret `GEMINI_API_KEY`; a misspelled `Gemniapikey` secret is retained only as a fallback safety net.
- CORS allowlist for `ar-gemini`: production `https://automotive-diy-proje-8ay4.bolt.host`, `http://localhost:5173`, and Bolt preview origins `*.webcontainer-api.io`, `*.bolt.new`, `*.bolt.host`. Allowed headers: `authorization, apikey, content-type, x-client-info, x-supabase-api-version`.
- Error handling contract: on Gemini HTTP non-2xx or missing key, log full response server-side and return sanitized `{ error: "..." }` with real HTTP status; never include the API key. Client reads error from failed invoke's `error.context` and displays the exact server message.
- Automatic model fallback: `/ask` and `/generate-project` try models in order `['gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-3.5-flash-lite']`; on HTTP 503/429 (or retired-model responses), wait 500 ms then try next model. Successful responses include a `model` field.
- Retired models removed from the chain: `gemini-4-argon` is retired for new users and blocked generation; replaced with `gemini-4-carbon`. Retired-model responses now fall through safely instead of failing.
- Response parsing broadened to handle differing text shapes across fallback models (fixes "Empty response" errors).
- Garage vehicle type introduced; Dashboard editor aligned to the same vehicle shape to keep type checks passing.
- Rationale: hydrogen intermittently returns 503 under load and argon is retired; the fallback chain prevents generation failures. Explicit error surfacing enables direct diagnosis.

## Open questions & assumptions

- Verified end-to-end: deployed function generates projects successfully via fallback without creating test records; type check and production build pass.
- Assumes Supabase project + `ar-gemini` function are the only server-side components for AI generation.
- `gemini-4-carbon` fallback path verified in production; hydrogen path unverified as the successful model in this run.