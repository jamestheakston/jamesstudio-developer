// Shared API-key access checks for the public endpoints (not a route: underscore folder)

export const API_FUNCTIONS = [
  'hello_world', 'get_reviews', 'get_review', 'get_projects', 'get_project', 'submit_form', 'ai_chat'
];

// Null/empty allowed_functions means the key can call every endpoint.
export function functionAllowed(keyRow, functionName) {
  const allowed = keyRow?.allowed_functions;
  return !Array.isArray(allowed) || allowed.length === 0 || allowed.includes(functionName);
}

const jsonError = (message, status, extra = {}, headers = {}) =>
  new Response(JSON.stringify({ message, error_code: status, ...extra }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers }
  });

// Returns an error Response if the key may not call this endpoint, else null.
export function checkFunctionScope(keyRow, functionName) {
  if (functionAllowed(keyRow, functionName)) return null;
  return jsonError('This API key is not allowed to use this endpoint.', 403);
}

// Per-user rate limit (requests per minute, sliding 60s window over api_usage).
// Pref comes from user_preferences.rate_limit_rpm (default 120, 1-1000; 0 disables).
// Returns { limited, limit, used, retryAfter }.
export async function checkRateLimit(env, userId) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const since = new Date(Date.now() - 60000).toISOString();

  const [prefRes, countRes] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}&select=rate_limit_rpm`, { headers }),
    fetch(`${env.SUPABASE_URL}/rest/v1/api_usage?user_id=eq.${userId}&request_timestamp=gte.${since}&select=user_id`, {
      method: 'HEAD',
      headers: { ...headers, Prefer: 'count=exact' }
    })
  ]);

  let limit = 120;
  let disabled = false;
  if (prefRes.ok) {
    const prefs = await prefRes.json();
    const rpm = Number(prefs?.[0]?.rate_limit_rpm);
    if (rpm === 0) disabled = true;
    else if (Number.isFinite(rpm) && rpm >= 1 && rpm <= 1000) limit = rpm;
  }

  if (disabled) return { limited: false, limit: null, used: 0, retryAfter: 60 };

  let used = 0;
  if (countRes.ok) {
    const range = countRes.headers.get('content-range') || '';
    used = Number(range.split('/')[1]) || 0;
  }

  return { limited: used >= limit, limit, used, retryAfter: 60 };
}

// Returns an error Response when over the limit, else null.
export async function enforceRateLimit(env, userId) {
  const rl = await checkRateLimit(env, userId);
  if (!rl.limited) return null;
  return jsonError(
    `Rate limit exceeded. Maximum ${rl.limit} requests per minute for your account.`,
    429,
    { limit: rl.limit, retry_after: rl.retryAfter },
    { 'Retry-After': String(rl.retryAfter) }
  );
}
