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
  let body = '';
  const width = (s, size) => [...s].reduce((w, c) => w + (WIDTHS[c.charCodeAt(0) - 32] || 556), 0) * size / 1000;
  const text = (value, x, y, { size = 9.5, bold = false, right = false } = {}) => {
    const s = String(value).replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
    const at = right ? x - width(s, size) * (bold ? 1.035 : 1) : x;
    body += `BT 0 g /${bold ? 'F2' : 'F1'} ${size} Tf ${at} ${y} Td (${s.replace(/[\\()]/g, '\\$&')}) Tj ET\n`;
  };
  const rule = (y, weight = 0.5, x = 50) => { body += `0 G ${weight} w ${x} ${y} m 545 ${y} l S\n`; };
  const num = n => n.toLocaleString('en-GB');
  const date = v => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const [plan, price, term] = PLANS[d.plan] || PLANS.free;
  const [y, m] = d.month.split('-').map(Number);
  const end = d.toDate ? d.issued : new Date(Date.UTC(y, m, 0));
  const period = `${date(`${d.month}-01`)} to ${date(end)}`;
  // Only monthly plans have a charge that belongs to this month
  const charge = term === 'per month' ? price : '£0.00';
  const note = term === 'per year' ? ' (paid annually)' : term === 'one-time' ? ' (paid once)' : '';

  text('James Studio', 50, 775, { size: 16, bold: true });
  text('jamesstudio.uk', 50, 758);
  text('hello@jamesstudio.uk', 50, 745);
  text('INVOICE', 545, 772, { size: 22, bold: true, right: true });

  text('Bill to', 50, 695, { bold: true });
  let email = d.email || '';
  while (width(email, 9.5) > 270) email = email.slice(0, -4) + '...';
  text(email, 50, 680);
  [['Invoice number', d.number], ['Invoice date', date(d.issued)], ['Billing period', period]].forEach(([label, value], i) => {
    text(label, 320, 695 - i * 15, { bold: true });
    text(value, 545, 695 - i * 15, { right: true });
  });

  const head = (y, cols) => {
    rule(y + 16, 1);
    cols.forEach(([label, x, right]) => text(label, x, y + 3, { bold: true, right }));
    rule(y - 6);
  };
  head(610, [['Description', 50], ['Qty', 370, true], ['Unit price', 460, true], ['Amount', 545, true]]);
  [[`${plan} plan${note}`, '1', charge, charge], ['API requests included in plan', num(d.total), '£0.00', '£0.00']]
    .forEach(([label, qty, unit, amount], i) => {
      const at = 586 - i * 24;
      text(label, 50, at);
      [[qty, 370], [unit, 460], [amount, 545]].forEach(([v, x]) => text(v, x, at, { right: true }));
      rule(at - 9, 0.25);
    });
  text('Subtotal', 370, 528);
  text(charge, 545, 528, { right: true });
  rule(518, 0.5, 370);
  text('Total (GBP)', 370, 501, { size: 11, bold: true });
  text(charge, 545, 501, { size: 11, bold: true, right: true });
  rule(491, 1, 370);

  text('Usage detail', 50, 446, { size: 11, bold: true });
  head(418, [['Endpoint', 50], ['Requests', 545, true]]);
  const rows = [...d.endpoints];
  const other = d.total - rows.reduce((sum, r) => sum + r[1], 0);
  if (other > 0) rows.push(['Other', other]);
  if (!rows.length) rows.push(['No requests in this period', 0]);
  let at = 397;
  for (const [name, n] of rows) {
    text(name, 50, at);
    text(num(n), 545, at, { right: true });
    rule(at - 7, 0.25);
    at -= 19;
  }
  text('Total requests', 50, at - 2, { bold: true });
  text(num(d.total), 545, at - 2, { bold: true, right: true });
  text(`Of which failed: ${num(d.failed)}`, 50, at - 18);

  rule(78, 0.5);
  text('This is not a payment receipt or a VAT invoice. Payment receipts are issued through Stripe.', 50, 62, { size: 8 });
  text('Billing period dates are in UTC.', 50, 50, { size: 8 });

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
