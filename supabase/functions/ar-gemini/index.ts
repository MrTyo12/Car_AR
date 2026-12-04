import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const allowedOrigins = new Set([
  'https://automotive-diy-proje-8ay4.bolt.host',
  'http://localhost:5173',
]);

const originAllowed = (origin: string | null) => {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    return host === 'bolt.new' || host.endsWith('.bolt.new') ||
      host === 'bolt.host' || host.endsWith('.bolt.host') ||
      host === 'webcontainer-api.io' || host.endsWith('.webcontainer-api.io');
  } catch {
    return false;
  }
};

const fallbackOrigin = 'https://automotive-diy-proje-8ay4.bolt.host';

const corsHeaders = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && originAllowed(origin) ? origin : fallbackOrigin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
});

const reply = (origin: string | null, status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: corsHeaders(origin) });

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const INTERACTION_MODELS = ['gemini-4-carbon', 'gemini-3.5-flash-lite'];

type GeminiInteractionResult = {
  response: Response;
  data: Record<string, unknown>;
  model: string;
};

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function callInteraction(
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<GeminiInteractionResult> {
  for (let index = 0; index < INTERACTION_MODELS.length; index += 1) {
    const model = INTERACTION_MODELS[index];
    const response = await fetch(`${GEMINI_BASE}/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, model }),
    });
    const raw = await response.json().catch(() => ({}));
    const data = raw && typeof raw === 'object' && !Array.isArray(raw)
      ? raw as Record<string, unknown>
      : {};

    const message = geminiErrorMessage(data).toLowerCase();
    const modelUnavailable = response.status === 404 || message.includes('no longer available') || message.includes('model not found');
    const shouldFallback = response.status === 503 || response.status === 429 || modelUnavailable;
    if (response.ok || !shouldFallback || index === INTERACTION_MODELS.length - 1) {
      return { response, data, model };
    }

    await wait(500);
  }

  throw new Error('No Gemini interaction model was attempted');
}

const textFromValue = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textFromValue).join('');
  if (!value || typeof value !== 'object') return '';

  const record = value as Record<string, unknown>;
  for (const key of ['text', 'output_text', 'content', 'parts', 'output']) {
    const text = textFromValue(record[key]);
    if (text) return text;
  }
  return '';
};

const interactionText = (data: Record<string, unknown>): string => {
  const direct = textFromValue(data.output_text);
  if (direct) return direct;

  const steps = Array.isArray(data.steps)
    ? data.steps.filter((step) => step && typeof step === 'object' && (step as Record<string, unknown>).type === 'model_output')
    : [];
  return textFromValue(steps) || textFromValue(data.outputs) || textFromValue(data.output);
};

const SYSTEM_INSTRUCTION =
  'You are an AR-HUD mechanic assistant for a 2020 Dodge Charger Scat Pack Widebody. ' +
  'Answer concisely in short spoken-style sentences suited to a heads-up display. ' +
  'Prioritize safety: always mention jack stands, battery disconnection, eye protection, or ventilation when relevant. ' +
  'Remind the user to verify torque specs against their OEM service manual.';

async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

const geminiErrorMessage = (data: Record<string, unknown> | undefined): string => {
  const err = data?.error as { message?: unknown } | undefined;
  if (err && typeof err.message === 'string' && err.message) return err.message;
  if (typeof data?.message === 'string' && data.message) return data.message;
  return 'Unknown Gemini error';
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin');

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (origin && !originAllowed(origin)) {
    return reply(origin, 403, { error: 'Origin denied' });
  }

  if (req.method !== 'POST') {
    return reply(origin, 405, { error: 'POST only' });
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY') ?? Deno.env.get('Gemniapikey');
    if (!apiKey) {
      console.error('ar-gemini: no GEMINI_API_KEY or Gemniapikey secret configured');
      return reply(origin, 503, { error: 'GEMINI_API_KEY secret is not configured on this project' });
    }

    const bearer = /^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(req.headers.get('Authorization') ?? '')?.[1];
    if (!bearer) return reply(origin, 401, { error: 'Authorization required' });

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) return reply(origin, 503, { error: 'Service unavailable' });

    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let userId: string | null = null;

    if (/^ar_[A-Za-z0-9_-]{43}$/.test(bearer)) {
      const tokenHash = await hash(bearer);
      const { data: session, error } = await db
        .from('repair_ar_sessions')
        .select('user_id,expires_at')
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (error) return reply(origin, 503, { error: 'Session service unavailable' });
      if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
        return reply(origin, 401, { error: 'AR session expired' });
      }
      userId = session.user_id;
    } else {
      const { data: auth, error } = await db.auth.getUser(bearer);
      if (error || !auth.user || auth.user.is_anonymous) {
        return reply(origin, 401, { error: 'Sign in required' });
      }
      userId = auth.user.id;
    }
    if (!userId) return reply(origin, 401, { error: 'Authorization failed' });

    const path = new URL(req.url).pathname.replace(/^.*\/ar-gemini/, '') || '/';

    if (!req.headers.get('Content-Type')?.startsWith('application/json')) {
      return reply(origin, 415, { error: 'JSON required' });
    }
    const raw = await req.text();
    // /locate-target carries a base64 image; allow up to 2 MB for that route only
    const bodyLimit = path === '/locate-target' ? 2 * 1024 * 1024 : 16384;
    if (raw.length > bodyLimit) return reply(origin, 413, { error: 'Request too large' });
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(origin, 400, { error: 'Invalid JSON' });
    }

    if (path === '/live-token') {
      const now = Date.now();
      const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
      const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();
      const res = await fetch(`${GEMINI_BASE}/auth_tokens`, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uses: 1, expireTime, newSessionExpireTime }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.name !== 'string') {
        console.error(`ar-gemini live-token: HTTP ${res.status}`, data);
        return reply(origin, res.status, { error: `Gemini live-token failed (HTTP ${res.status}): ${geminiErrorMessage(data)}` });
      }
      return reply(origin, 200, {
        token: data.name,
        model: 'gemini-3.8-live',
        ws_url:
          'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained',
        expires_at: expireTime,
      });
    }

    if (path === '/ask') {
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      const context = typeof body.context === 'string' ? body.context.slice(0, 4000) : '';
      if (question.length < 1 || question.length > 1000) {
        return reply(origin, 400, { error: 'question must be 1-1000 characters' });
      }
      const result = await callInteraction(apiKey, {
        store: false,
        system_instruction: SYSTEM_INSTRUCTION,
        input: context ? `${context}\n\nQuestion: ${question}` : question,
      });
      const { response: res, data, model } = result;
      if (!res.ok) {
        console.error(`ar-gemini ask: HTTP ${res.status} model ${model}`, data);
        return reply(origin, res.status, { error: `Gemini request failed (HTTP ${res.status}): ${geminiErrorMessage(data)}` });
      }
      const answer = interactionText(data);
      if (!answer) return reply(origin, 502, { error: 'Empty response' });
      return reply(origin, 200, { answer, model });
    }

    if (path === '/locate-target') {
      const imageBase64 = typeof body.image_base64 === 'string' ? body.image_base64.trim() : '';
      const mimeType = typeof body.mime_type === 'string' && /^image\/(jpeg|png|webp|heic|heif)$/.test(body.mime_type)
        ? body.mime_type
        : 'image/jpeg';
      const context = typeof body.context === 'string' ? body.context.slice(0, 2000) : '';
      const targetHint = typeof body.target_hint === 'string' ? body.target_hint.slice(0, 500) : '';
      if (!imageBase64 || imageBase64.length < 100) {
        return reply(origin, 400, { error: 'image_base64 is required' });
      }
      if (!/^[A-Za-z0-9+/=\r\n_-]+$/.test(imageBase64)) {
        return reply(origin, 400, { error: 'image_base64 must be base64-encoded image data' });
      }

      const normalizedImage = imageBase64.includes('-') || imageBase64.includes('_')
        ? imageBase64.replace(/-/g, '+').replace(/_/g, '/')
        : imageBase64;

      const schema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          targets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                kind: { type: 'string', enum: ['bolt', 'part', 'jack_point', 'hazard'] },
                box_2d: {
                  type: 'array',
                  items: { type: 'integer', minimum: 0, maximum: 1000 },
                  minItems: 4,
                  maxItems: 4,
                },
              },
              required: ['label', 'kind', 'box_2d'],
            },
          },
          safety_warnings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                severity: { type: 'string', enum: ['critical', 'warning', 'caution'] },
                message: { type: 'string' },
                requires_confirmation: { type: 'boolean' },
              },
              required: ['severity', 'message', 'requires_confirmation'],
            },
          },
        },
        required: ['summary', 'targets', 'safety_warnings'],
      };

      const prompt = [
        'You are an automotive AR safety and repair inspector looking at a live camera frame from a mechanic\'s headset.',
        targetHint ? `The mechanic is looking for: ${targetHint}.` : 'Identify the fasteners, parts, and jack points relevant to the task at hand.',
        context ? `Current repair context: ${context}` : '',
        'Detect bolts, fasteners, components, and jack points relevant to the active repair step and point them out with tight bounding boxes.',
        'ALWAYS inspect the frame for visible safety hazards, including but not limited to: a tire still on the ground or vehicle not resting on jack stands before lug-nut or under-vehicle work, missing wheel chocks, hot components (exhaust, engine), and a battery still connected during electrical work.',
        'Any critical hazard must be listed with severity "critical" and requires_confirmation set to true so the mechanic must acknowledge it before continuing.',
        'Return box_2d as [ymin, xmin, ymax, xmax] integers normalized 0-1000 with a top-left origin.',
      ].filter(Boolean).join(' ');

      const result = await callInteraction(apiKey, {
        store: false,
        input: [
          { type: 'image', data: normalizedImage, mime_type: mimeType },
          { type: 'text', text: prompt },
        ],
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      const { response: res, data, model } = result;
      if (!res.ok) {
        console.error(`ar-gemini locate-target: HTTP ${res.status} model ${model}`, data);
        return reply(origin, res.status, { error: `Gemini request failed (HTTP ${res.status}): ${geminiErrorMessage(data)}` });
      }

      const visionText = interactionText(data);
      if (!visionText) return reply(origin, 502, { error: 'Empty response' });

      let vision: {
        summary?: string;
        targets?: { label?: string; kind?: string; box_2d?: number[] }[];
        safety_warnings?: { severity?: string; message?: string; requires_confirmation?: boolean }[];
      };
      try {
        vision = JSON.parse(visionText);
      } catch {
        return reply(origin, 502, { error: 'Unparseable vision response' });
      }
      if (!Array.isArray(vision.targets) || !Array.isArray(vision.safety_warnings)) {
        return reply(origin, 502, { error: 'Incomplete vision response' });
      }

      const validKinds = new Set(['bolt', 'part', 'jack_point', 'hazard']);
      const targets = vision.targets
        .filter((t) => t && typeof t.label === 'string' && Array.isArray(t.box_2d) && t.box_2d.length === 4)
        .map((t) => ({
          label: (t.label ?? '').slice(0, 200),
          kind: validKinds.has(t.kind ?? '') ? t.kind : 'part',
          box_2d: (t.box_2d ?? []).map((n) => Math.min(1000, Math.max(0, Math.round(n)))) as [number, number, number, number],
        }));

      const validSeverities = new Set(['critical', 'warning', 'caution']);
      const safetyWarnings = vision.safety_warnings
        .filter((w) => w && typeof w.message === 'string' && w.message)
        .map((w) => ({
          severity: validSeverities.has(w.severity ?? '') ? w.severity : 'caution',
          message: (w.message ?? '').slice(0, 500),
          requires_confirmation: w.severity === 'critical' ? true : Boolean(w.requires_confirmation),
        }));

      return reply(origin, 200, {
        summary: typeof vision.summary === 'string' ? vision.summary.slice(0, 1000) : '',
        targets,
        safety_warnings: safetyWarnings,
        model,
      });
    }

    if (path === '/generate-project') {
      const vehicle = typeof body.vehicle === 'string' ? body.vehicle.trim() : '';
      const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
      const notes = typeof body.notes === 'string' ? body.notes.slice(0, 2000) : '';
      const save = body.save === true;
      const vehicleId = typeof body.vehicle_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.vehicle_id)
        ? body.vehicle_id
        : null;
      if (!vehicle || !goal) return reply(origin, 400, { error: 'vehicle and goal are required' });

      const schema = {
        type: 'object',
        properties: {
          title: { type: 'string' },
          category: { type: 'string', enum: ['Performance', 'Maintenance', 'Electrical', 'Suspension', 'Brakes', 'Exterior', 'Interior'] },
          difficulty: { type: 'integer', minimum: 1, maximum: 10 },
          est_hours: { type: 'number', minimum: 0.25, maximum: 40 },
          steps: {
            type: 'array',
            minItems: 3,
            maxItems: 20,
            items: {
              type: 'object',
              properties: {
                description: { type: 'string' },
                fastener_info: { type: 'string' },
                torque_spec: { type: 'string' },
                tools_required: { type: 'string' },
              },
              required: ['description', 'fastener_info', 'torque_spec', 'tools_required'],
            },
          },
        },
        required: ['title', 'category', 'difficulty', 'est_hours', 'steps'],
      };

      const result = await callInteraction(apiKey, {
        store: false,
        system_instruction:
          SYSTEM_INSTRUCTION +
          ' Generate a realistic DIY project plan. Start with safety preparation steps. Append " (verify OEM spec)" to every torque spec.',
        input: `Vehicle: ${vehicle}\nGoal: ${goal}${notes ? `\nNotes: ${notes}` : ''}`,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      });
      const { response: res, data, model } = result;
      if (!res.ok) {
        console.error(`ar-gemini generate-project: HTTP ${res.status} model ${model}`, data);
        return reply(origin, res.status, { error: `Gemini request failed (HTTP ${res.status}): ${geminiErrorMessage(data)}` });
      }

      const planText = interactionText(data);
      if (!planText) return reply(origin, 502, { error: 'Empty response' });

      let plan: {
        title?: string;
        category?: string;
        difficulty?: number;
        est_hours?: number;
        steps?: { description?: string; fastener_info?: string; torque_spec?: string; tools_required?: string }[];
      };
      try {
        plan = JSON.parse(planText);
      } catch {
        return reply(origin, 502, { error: 'Unparseable plan' });
      }
      if (!plan.title || !Array.isArray(plan.steps) || plan.steps.length === 0) {
        return reply(origin, 502, { error: 'Incomplete plan' });
      }

      if (!save) return reply(origin, 200, { project: plan, saved: false, model });

      if (vehicleId) {
        const { data: vehicleRow } = await db
          .from('vehicles')
          .select('id')
          .eq('id', vehicleId)
          .maybeSingle();
        if (!vehicleRow) return reply(origin, 400, { error: 'Unknown vehicle_id' });
      }

      const { data: created, error: pErr } = await db
        .from('projects')
        .insert({
          title: plan.title,
          category: plan.category ?? 'Maintenance',
          difficulty: Math.min(10, Math.max(1, Math.round(plan.difficulty ?? 5))),
          est_hours: Math.min(40, Math.max(0.25, plan.est_hours ?? 1)),
          description: goal,
          status: 'Not Started',
          ...(vehicleId ? { vehicle_id: vehicleId } : {}),
        })
        .select()
        .single();
      if (pErr || !created) return reply(origin, 503, { error: 'Project save unavailable' });

      const stepRows = plan.steps.slice(0, 20).map((s, i) => ({
        project_id: created.id,
        description: (s.description ?? '').slice(0, 1000) || 'Step',
        fastener_info: (s.fastener_info ?? 'N/A').slice(0, 300),
        torque_spec: (s.torque_spec ?? 'N/A').slice(0, 300),
        tools_required: (s.tools_required ?? 'N/A').slice(0, 300),
        completed: false,
        step_order: i,
      }));
      const { data: createdSteps, error: sErr } = await db
        .from('project_steps')
        .insert(stepRows)
        .select();
      if (sErr) return reply(origin, 503, { error: 'Step save unavailable' });

      return reply(origin, 200, { project: { ...created, steps: createdSteps ?? [] }, saved: true, model });
    }

    return reply(origin, 404, { error: 'Route unavailable' });
  } catch {
    return reply(origin, 400, { error: 'Request could not be processed' });
  }
});
