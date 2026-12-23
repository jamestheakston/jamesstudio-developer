// Cloudflare Pages Function: GET /function/invoice?month=YYYY-MM
// Usage report document: plans are shown by name and allowance only, never priced
const PLANS = {
  free: { name: 'Free', allowance: '10,000 requests per month', limit: 10000 },
  hobbyist: { name: 'Hobbyist', allowance: '25,000 requests per month', limit: 25000 },
  pro: { name: 'Pro', allowance: '50,000 requests per month', limit: 50000 },
  lifetime: { name: 'Pro Lifetime', allowance: '50,000 requests per month', limit: 50000 },
  enterprise: { name: 'Enterprise', allowance: '100,000 requests per day', limit: null }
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
  const GREEN = [0.086, 0.702, 0.392];
  const GREEN_DARK = [0.043, 0.478, 0.259];
  const GREEN_TINT = [0.914, 0.969, 0.937];
  const GRAY = [0.353, 0.384, 0.361];
  const PALE = [0.604, 0.635, 0.612];
  const TRACK = [0.898, 0.902, 0.898];
  const MINT = [0.82, 0.93, 0.88];
  const WHITE = [1, 1, 1];
  const text = (value, x, y, { size = 9.5, bold = false, right = false, color } = {}) => {
    const s = String(value).replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
    const at = right ? x - width(s, size) * (bold ? 1.035 : 1) : x;
    const c = color ? `${color.map(v => v.toFixed(3)).join(' ')} rg` : '0 g';
    body += `BT ${c} /${bold ? 'F2' : 'F1'} ${size} Tf ${at} ${y} Td (${s.replace(/[\\()]/g, '\\$&')}) Tj ET\n`;
  };
  const fill = (x, y, w, h, color) => {
    body += `${color.map(v => v.toFixed(3)).join(' ')} rg ${x} ${y} ${w} ${h} re f 0 g\n`;
  };
  const rule = (y, weight = 0.5, x = 50) => { body += `0 G ${weight} w ${x} ${y} m 545 ${y} l S\n`; };
  const num = n => n.toLocaleString('en-GB');
  const date = v => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const plan = PLANS[d.plan] || PLANS.free;
  const [y, m] = d.month.split('-').map(Number);
  const end = d.toDate ? d.issued : new Date(Date.UTC(y, m, 0));
  const period = `${date(`${d.month}-01`)} to ${date(end)}`;
  const total = d.total || 0;
  const failed = d.failed || 0;
  const okCount = Math.max(0, total - failed);
  const successRate = total ? Math.round(okCount / total * 100) : 100;
  const usedPct = plan.limit ? Math.min(100, total / plan.limit * 100) : null;

  // Header band
  fill(0, 768, 595, 74, GREEN);
  text('James Studio', 50, 816, { size: 15, bold: true, color: WHITE });
  text('developer.jamesstudio.uk', 50, 800, { size: 8, color: MINT });
  text('USAGE REPORT', 545, 809, { size: 21, bold: true, right: true, color: WHITE });

  // Prepared-for and report meta
  text('Prepared for', 50, 745, { bold: true });
  let email = d.email || '';
  while (width(email, 9.5) > 270) email = email.slice(0, -4) + '...';
  text(email, 50, 731);
  [['Usage period', period], ['Report generated', date(d.issued)], ['Reference', d.number]]
    .forEach(([label, value], i) => {
      text(label, 320, 745 - i * 15, { bold: true });
      text(value, 545, 745 - i * 15, { right: true });
    });

  // Current plan card
  fill(50, 592, 250, 106, GREEN_TINT);
  text('CURRENT PLAN', 62, 680, { size: 8, bold: true, color: GREEN_DARK });
  text(plan.name, 62, 662, { size: 18, bold: true, color: GREEN_DARK });
  text(plan.allowance, 62, 647, { size: 8.5, color: GRAY });
  if (usedPct !== null) {
    fill(62, 624, 226, 7, TRACK);
    fill(62, 624, Math.max(0, 226 * usedPct / 100), 7, GREEN);
    text(`${Math.round(usedPct)}% of allowance used`, 62, 612, { size: 8, color: GRAY });
    text(`${num(total)} / ${num(plan.limit)}`, 288, 612, { size: 8, bold: true, right: true, color: GREEN_DARK });
  } else {
    text(`${num(total)} requests in this period`, 62, 612, { size: 8, color: GRAY });
  }

  // Usage overview
  text('USAGE OVERVIEW', 330, 680, { size: 9, bold: true, color: GREEN_DARK });
  text(num(total), 330, 636, { size: 32, bold: true });
  text('total requests', 330, 621, { size: 9, color: GRAY });
  rule(608, 0.5, 330);
  [['Successful', num(okCount), null], ['Failed', num(failed), failed ? [0.75, 0.25, 0.25] : null], ['Success rate', `${successRate}%`, null]]
    .forEach(([label, value, color], i) => {
      const ry = 588 - i * 20;
      text(label, 330, ry, { size: 9, color: GRAY });
      text(value, 545, ry, { size: 10, bold: true, right: true, color: color || undefined });
    });

  // Requests by endpoint
  text('REQUESTS BY ENDPOINT', 50, 556, { size: 10, bold: true, color: GREEN_DARK });
  rule(544, 1);
  text('Endpoint', 50, 530, { bold: true });
  text('Requests', 360, 530, { bold: true, right: true });
  text('Share', 545, 530, { bold: true, right: true });
  rule(520, 0.5);
  const rows = [...(d.endpoints || [])];
  const counted = rows.reduce((sum, r) => sum + r[1], 0);
  const other = total - counted;
  if (other > 0) rows.push(['Other', other]);
  if (!rows.length) rows.push(['No requests in this period', 0]);
  let at = 500;
  for (const [name, n] of rows) {
    text(name, 50, at);
    text(num(n), 360, at, { right: true });
    const share = total ? n / total : 0;
    fill(390, at - 5, 110, 5, TRACK);
    if (share > 0) fill(390, at - 5, Math.max(3, 110 * share), 5, GREEN);
    text(`${Math.round(share * 100)}%`, 545, at, { right: true, color: GRAY });
    rule(at - 9, 0.25);
    at -= 22;
  }
  rule(at + 9, 0.8);
  const ty = at - 4;
  text('Total', 50, ty, { bold: true });
  text(num(total), 360, ty, { bold: true, right: true });
  text('100%', 545, ty, { bold: true, right: true });
  text(`Of which failed: ${num(failed)}`, 50, ty - 18, { size: 8.5, color: GRAY });
  text('Counts include every request received in the period, successful or failed.', 50, ty - 34, { size: 8, color: PALE });

  rule(78, 0.5);
  text('Usage is measured in UTC and covers all API endpoints available on your plan.', 50, 62, { size: 8, color: PALE });
  text('This document is a usage summary only - it is not an invoice, receipt, or VAT document.', 50, 50, { size: 8, color: PALE });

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
