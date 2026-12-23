// Cloudflare Pages Function: GET /function/invoice?month=YYYY-MM
import { getReportData, makePdf, PLANS } from '../_shared/report.js';
import { sendEmail, usageReportEmailHtml, reportEmailSent, markReportEmailSent } from '../_shared/email.js';

export async function onRequestGet({ request, env, waitUntil }) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Identify the user from their session token, never from the query string
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) return new Response('Not signed in', { status: 401 });
    const auth = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: key, Authorization: `Bearer ${token}` }
    });
    if (!auth.ok) return new Response('Not signed in', { status: 401 });
    const user = await auth.json();

    const month = new URL(request.url).searchParams.get('month') || '';
    const current = new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > current || month < user.created_at.slice(0, 7)) {
      return new Response('Invalid month', { status: 400 });
    }

    const data = await getReportData(env, user, month);
    const pdf = makePdf({ ...data, month, email: user.email, toDate: month === current,
      number: `JS-${month.replace('-', '')}-${user.id.slice(0, 8).toUpperCase()}` });

    // Email a copy of the report, at most once per user per month (best-effort).
    // Runs in the background so it can't delay or break the PDF response.
    const emailReport = async () => {
      try {
        if (!user.email || await reportEmailSent(env, user.id, month)) return;
        const plan = PLANS[data.plan] || PLANS.free;
        const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        const { ok } = await sendEmail(env, {
          to: user.email,
          subject: `Your ${monthName} Usage Report - James Studio`,
          html: usageReportEmailHtml({ monthName, planName: plan.name, allowance: plan.allowance, data })
        });
        if (ok) await markReportEmailSent(env, user.id, month);
      } catch (e) {
        console.error('report email failed:', e);
      }
    };
    if (waitUntil) waitUntil(emailReport());
    else await emailReport();

    return new Response(pdf, {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Could not create report', { status: 500 });
  }
}
