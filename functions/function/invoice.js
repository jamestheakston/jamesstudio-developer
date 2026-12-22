// Cloudflare Pages Function: GET /function/invoice?month=YYYY-MM
const PLANS = {
  free: ['Free', '£0.00', '10,000 per month'],
  hobbyist: ['Hobbyist', '£2.99 per month', '25,000 per month'],
  pro: ['Pro', '£0.99 per month', '50,000 per month'],
  lifetime: ['Pro Lifetime', '£49.99 one-time', '50,000 per month'],
  enterprise: ['Enterprise', '£115.99 per year', '100,000 per day']
};
const ENDPOINTS = ['hello_world', 'get_reviews', 'get_review', 'get_projects', 'get_project', 'submit_form', 'ai_chat'];

export async function onRequestGet({ request, env }) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const db = (path, init = {}, token = key) => fetch(env.SUPABASE_URL + path, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${token}`, ...init.headers }
  });
  const ok = async res => {
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
    return res;
  };

  try {
    // Identify the user from their session token, never from the query string
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) return new Response('Not signed in', { status: 401 });
    const auth = await db('/auth/v1/user', {}, token);
    if (!auth.ok) return new Response('Not signed in', { status: 401 });
    const user = await auth.json();

    const month = new URL(request.url).searchParams.get('month') || '';
    const current = new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > current || month < user.created_at.slice(0, 7)) {
      return new Response('Invalid month', { status: 400 });
    }

    const saved = `/rest/v1/usage_invoices?user_id=eq.${user.id}&month=eq.${month}&select=data`;
    let data = month < current ? (await (await ok(await db(saved))).json())[0]?.data : null;

    if (!data) {
      const [y, m] = month.split('-').map(Number);
      const range = `user_id=eq.${user.id}&request_timestamp=gte.${month}-01T00:00:00Z` +
        `&request_timestamp=lt.${new Date(Date.UTC(y, m, 1)).toISOString()}`;
      const count = async (filter = '') => {
        const res = await ok(await db(`/rest/v1/api_usage?select=user_id&${range}${filter}`,
          { method: 'HEAD', headers: { Prefer: 'count=exact' } }));
        return Number(res.headers.get('content-range').split('/')[1]);
      };
      const [total, failed, ...each] = await Promise.all([
        count(), count('&status=eq.error'), ...ENDPOINTS.map(e => count(`&function_name=eq.${e}`))
      ]);
      const prefs = await (await ok(await db(`/rest/v1/user_preferences?user_id=eq.${user.id}&select=plan`))).json();
      data = {
        plan: prefs[0]?.plan || 'free',
        issued: new Date().toISOString().slice(0, 10),
        total, failed,
        endpoints: ENDPOINTS.map((name, i) => [name, each[i]]).filter(([, n]) => n)
      };
      if (month < current) {
        await ok(await db('/rest/v1/usage_invoices?on_conflict=user_id,month', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates' },
          body: JSON.stringify({ user_id: user.id, month, data })
        }));
      }
    }

    const [plan, price, allowance] = PLANS[data.plan] || PLANS.free;
    const number = `JS-${month.replace('-', '')}-${user.id.slice(0, 8).toUpperCase()}`;
    const pdf = makePdf([
      ['James Studio - Usage Invoice', '', 18],
      ['Invoice number', number],
      ['Account', user.email],
      ['Period (UTC)', month + (month === current ? ' (to date)' : '')],
      ['Issued', data.issued],
      [],
      ['Plan', plan],
      ['Plan price', price],
      ['Request allowance', allowance],
      [],
      ['Endpoint', 'Requests', 13],
      ...data.endpoints.map(([name, n]) => [name, n.toLocaleString('en-GB')]),
      ['Total requests', data.total.toLocaleString('en-GB'), 13],
      ['Failed requests', data.failed.toLocaleString('en-GB')],
      [],
      ['This is a summary of usage, not a payment receipt.', '', 9]
    ]);
    return new Response(pdf, {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Could not create invoice', { status: 500 });
  }
}

// Minimal one-page A4 PDF, so no npm packages are needed
function makePdf(rows) {
  const text = (s, x, y, size) =>
    `BT /F1 ${size} Tf ${x} ${y} Td (${String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e\xa0-\xff]/g, '?')}) Tj ET\n`;
  let y = 780, body = '';
  for (const [label = '', value = '', size = 11] of rows) {
    body += text(label, 56, y, size) + text(value, 320, y, size);
    y -= size + 11;
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${body.length} >>\nstream\n${body}endstream`
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}
