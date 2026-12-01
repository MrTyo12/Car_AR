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
- Edge Function `ar-gemini` exposes `generate-project` route; invoked via `supabase.functions.invoke('ar-gemini/generate-project', ...)`.
- Gemini API key read from Supabase secret `GEMINI_API_KEY`; a misspelled `Gemniapikey` secret is retained only as a fallback safety net.
- CORS allowlist for `ar-gemini`: production `https://automotive-diy-proje-8ay4.bolt.host`, `http://localhost:5173`, and Bolt preview origins `*.webcontainer-api.io`, `*.bolt.new`, `*.bolt.host`.
- Allowed headers: `authorization, apikey, content-type, x-client-info, x-supabase-api-version`.
- Error handling contract: on Gemini HTTP non-2xx or missing key, log full response server-side and return sanitized `{ error: "..." }` with real HTTP status; never include the API key.
- Client reads error JSON from failed invoke's `error.context` and displays the exact server message; generic fallback only when no message is present.
- Rationale: prior generic "Gemini could not generate a project" message hid the real cause (CORS, key, model name); explicit surfacing enables direct diagnosis.

## Open questions & assumptions

- Gemini model `gemini-4-hydrogen` may not be valid on the user's API key — awaiting end-to-end confirmation from user.
- End-to-end Gemini generation path not yet verified by assistant (requires user credentials); fixes verified via preflight and secret list only.
- Assumes Supabase project + `ar-gemini` function are the only server-side components for AI generation.