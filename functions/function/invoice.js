// Cloudflare Pages Function: GET /function/invoice?month=YYYY-MM
const PLANS = {
  free: ['Free', '£0.00', 'No charge', 10000],
  hobbyist: ['Hobbyist', '£2.99', 'per month', 25000],
  pro: ['Pro', '£0.99', 'per month', 50000],
  lifetime: ['Pro Lifetime', '£49.99', 'one-time', 50000],
  enterprise: ['Enterprise', '£115.99', 'per year', null] // daily allowance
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

    const pdf = makePdf({ ...data, month, email: user.email, toDate: month === current,
      number: `JS-${month.replace('-', '')}-${user.id.slice(0, 8).toUpperCase()}` });
    return new Response(pdf, {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Could not create invoice', { status: 500 });
  }
}

// One-page A4 PDF drawn by hand, so no npm packages are needed
const WIDTHS = ('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 ' +
  '278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 ' +
  '667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 ' +
  '500 722 500 500 500 334 260 334 584').split(' ').map(Number);

function makePdf(d) {
  const INK = '0.043 0.059 0.047', MUTED = '0.353 0.384 0.361', LINE = '0.902 0.918 0.906',
    SOFT = '0.969 0.976 0.969', GREEN = '0.086 0.702 0.392', DARK = '0.043 0.478 0.259', WHITE = '1 1 1';
  let body = '';
  const width = (s, size) => [...s].reduce((w, c) => w + (WIDTHS[c.charCodeAt(0) - 32] || 556), 0) * size / 1000;
  // Times-Roman widths for the only right-aligned serif text: the title and prices
  const SERIF = { U: 722, I: 333, s: 389, a: 444, g: 500, e: 444, ' ': 250, n: 500, v: 500, o: 500, i: 278, c: 444, '.': 250 };
  const serifWidth = (s, size) => [...s].reduce((w, c) => w + (SERIF[c] || 500), 0) * size / 1000;
  const text = (value, x, y, { size = 10, font = 'F1', color = INK, right = false } = {}) => {
    const s = String(value).replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
    body += `BT ${color} rg /${font} ${size} Tf ${right ? x - (font === 'F3' ? serifWidth(s, size) : width(s, size) * (font === 'F2' ? 1.035 : 1)) : x} ${y} Td (${s.replace(/[\\()]/g, '\\$&')}) Tj ET\n`;
  };
  const rect = (x, y, w, h, color) => { body += `${color} rg ${x} ${y} ${w} ${h} re f\n`; };
  const round = (x, y, w, h, r, color) => {
    const k = r * 0.45, X = x + w, Y = y + h;
    body += `${color} rg ${x + r} ${y} m ${X - r} ${y} l ${X - k} ${y} ${X} ${y + k} ${X} ${y + r} c ` +
      `${X} ${Y - r} l ${X} ${Y - k} ${X - k} ${Y} ${X - r} ${Y} c ${x + r} ${Y} l ${x + k} ${Y} ${x} ${Y - k} ${x} ${Y - r} c ` +
      `${x} ${y + r} l ${x} ${y + k} ${x + k} ${y} ${x + r} ${y} c f\n`;
  };
  const num = n => n.toLocaleString('en-GB');
  const date = v => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const [plan, price, term, limit] = PLANS[d.plan] || PLANS.free;
  const [y, m] = d.month.split('-').map(Number);
  const end = d.toDate ? d.issued : new Date(Date.UTC(y, m, 0));

  // Header
  rect(0, 834, 595, 8, GREEN);
  round(48, 768, 34, 34, 10, GREEN);
  text('J', 60, 778, { size: 22, font: 'F3', color: INK });
  text('James Studio', 92, 787, { size: 14, font: 'F2' });
  text('Developers', 92, 772, { color: MUTED });
  text('Usage Invoice', 547, 776, { size: 28, font: 'F3', right: true });
  rect(48, 745, 499, 0.75, LINE);

  // Details
  text('Billed to', 48, 720, { color: MUTED });
  let email = d.email || '';
  while (width(email, 12) > 250) email = email.slice(0, -4) + '...';
  text(email, 48, 702, { size: 12, font: 'F2' });
  [['Invoice number', d.number], ['Issued', date(d.issued)], ['Period from', date(`${d.month}-01`)],
    [d.toDate ? 'To date (UTC)' : 'Period to (UTC)', date(end)]].forEach(([label, value], i) => {
    text(label, 335, 720 - i * 19, { color: MUTED });
    text(value, 547, 720 - i * 19, { font: 'F2', right: true });
  });

  // Summary card
  round(48, 510, 499, 112, 12, SOFT);
  text('Total requests', 68, 596, { color: MUTED });
  text(num(d.total), 68, 558, { size: 34, font: 'F3' });
  if (limit) {
    round(68, 540, 270, 7, 3.5, LINE);
    if (d.total) round(68, 540, Math.max(7, 270 * Math.min(1, d.total / limit)), 7, 3.5, GREEN);
    text(`${(d.total / limit * 100).toFixed(1)}% of ${num(limit)} monthly allowance`, 68, 524, { size: 9, color: MUTED });
  } else {
    text('Allowance: 100,000 requests per day', 68, 532, { size: 9, color: MUTED });
  }
  rect(368, 526, 0.75, 80, LINE);
  text(`${plan} plan`, 527, 596, { color: MUTED, right: true });
  text(price, 527, 558, { size: 30, font: 'F3', color: DARK, right: true });
  text(term, 527, 540, { color: MUTED, right: true });

  // Endpoint table
  round(48, 456, 499, 28, 7, INK);
  text('Endpoint', 62, 466, { font: 'F2', color: WHITE });
  text('Share of requests', 240, 466, { font: 'F2', color: WHITE });
  text('Requests', 533, 466, { font: 'F2', color: WHITE, right: true });
  const rows = [...d.endpoints].sort((p, q) => q[1] - p[1]);
  const other = d.total - rows.reduce((sum, r) => sum + r[1], 0);
  if (other > 0) rows.push(['Other', other]);
  let at = 434;
  for (const [name, n] of rows) {
    const share = n / d.total;
    text(name, 62, at);
    round(240, at, 180, 6, 3, LINE);
    round(240, at, Math.max(6, 180 * share), 6, 3, GREEN);
    text(`${(share * 100).toFixed(1)}%`, 464, at, { size: 9, color: MUTED, right: true });
    text(num(n), 533, at, { right: true });
    rect(48, at - 10, 499, 0.5, LINE);
    at -= 27;
  }
  if (!rows.length) { text('No requests in this period.', 62, at, { color: MUTED }); at -= 27; }

  // Totals
  at -= 10;
  [['Successful', d.total - d.failed], ['Failed', d.failed]].forEach(([label, n]) => {
    text(label, 370, at, { color: MUTED });
    text(num(n), 533, at, { right: true });
    at -= 19;
  });
  round(356, at - 14, 191, 28, 7, SOFT);
  text('Total', 370, at - 4, { size: 11, font: 'F2' });
  text(num(d.total), 533, at - 4, { size: 11, font: 'F2', color: DARK, right: true });

  // Footer
  rect(48, 82, 499, 0.75, LINE);
  text('This is a summary of usage, not a payment receipt.', 48, 62, { size: 9, color: MUTED });
  text('Questions? hello@jamesstudio.uk', 48, 47, { size: 9, color: MUTED });
  text('docs.jamesstudio.uk', 547, 47, { size: 9, color: DARK, right: true });

  const font = name => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>',
    font('Helvetica'), font('Helvetica-Bold'), font('Times-Roman'),
    `<< /Length ${body.length} >>\nstream\n${body}endstream`
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const pos = out.length;
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return pos;
  });
  const xref = out.length;
  out += `xref\n0 8\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}
