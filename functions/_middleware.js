// Cloudflare Pages Functions middleware: runs before every function route.
// Logs failed public-API requests (HTTP >= 400) to api_usage so they show
// up in the dashboard Logs and usage reports. Successful requests are
// already logged by each endpoint, so nothing is double-counted.
const API_FUNCTIONS = new Set([
  'hello_world', 'get_reviews', 'get_review', 'get_projects', 'get_project', 'submit_form', 'ai_chat'
]);

export async function onRequest(context) {
  const start = Date.now();
  const response = await context.next();

  try {
    const fn = new URL(context.request.url).pathname.split('/').filter(Boolean).pop();
    if (response.status < 400 || !API_FUNCTIONS.has(fn)) return response;

    const auth = context.request.headers.get('authorization') || '';
    if (!auth.startsWith('Bearer ')) return response;
    const apiKey = auth.slice(7);

    const key = context.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = { apikey: key, Authorization: `Bearer ${key}` };

    // Attribute the failure to the key's owner (invalid keys can't be logged:
    // api_usage.user_id is NOT NULL)
    const keyRes = await fetch(
      `${context.env.SUPABASE_URL}/rest/v1/api_keys?key_value=eq.${encodeURIComponent(apiKey)}&select=id,user_id&limit=1`,
      { headers }
    );
    if (!keyRes.ok) return response;
    const rows = await keyRes.json();
    if (!rows.length) return response;

    // Pull the exact error info out of the response body (cloned, so the
    // client still receives the untouched response)
    let errorMessage = null;
    try {
      const body = await response.clone().text();
      try {
        const parsed = JSON.parse(body);
        errorMessage = parsed?.message || parsed?.error || null;
      } catch {
        errorMessage = body.slice(0, 500) || null;
      }
    } catch {}

    await fetch(`${context.env.SUPABASE_URL}/rest/v1/api_usage`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key_id: rows[0].id,
        user_id: rows[0].user_id,
        function_name: fn,
        status: 'error',
        error_code: response.status,
        error_message: errorMessage ? String(errorMessage).slice(0, 1000) : null,
        origin: context.request.headers.get('origin') || context.request.headers.get('referer') || null,
        user_agent: context.request.headers.get('user-agent') || null,
        response_time_ms: Date.now() - start
      })
    });
  } catch (e) {
    console.error('failure logging error:', e);
  }

  return response;
}
