// Cloudflare Pages Function: GET /function/email-usage-report?month=YYYY-MM
// Emails the usage report PDF for a month to the signed-in user's account email.
import { getReportData, makePdf, PLANS } from '../_shared/report.js';
import { sendEmail, bytesToBase64 } from '../_shared/email.js';

export async function onRequestGet({ request, env }) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) return new Response('Not signed in', { status: 401 });
    const auth = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: key, Authorization: `Bearer ${token}` }
    });
    if (!auth.ok) return new Response('Not signed in', { status: 401 });
    const user = await auth.json();
    if (!user.email) return new Response('No email on account', { status: 400 });

    const month = new URL(request.url).searchParams.get('month') || '';
    const current = new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > current || month < user.created_at.slice(0, 7)) {
      return new Response('Invalid month', { status: 400 });
    }

    const data = await getReportData(env, user, month);
    const pdf = makePdf({ ...data, month, email: user.email, toDate: month === current,
      number: `JS-${month.replace('-', '')}-${user.id.slice(0, 8).toUpperCase()}` });

    const plan = PLANS[data.plan] || PLANS.free;
    const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const okCount = (data.total || 0) - (data.failed || 0);
    const rate = data.total ? Math.round(okCount / data.total * 100) : 100;
    const rows = (data.endpoints || []).map(([name, n]) =>
      `<tr><td style="padding:6px 12px;border-bottom:1px solid #e2e8f0;">${name}</td><td style="padding:6px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${n.toLocaleString('en-GB')}</td></tr>`).join('');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
          <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
        </div>
        <h1 style="color: #0b0f0c; margin-bottom: 10px;">Your ${monthName} Usage Report</h1>
        <p style="color: #4a5568; line-height: 1.6;">Here is your API usage summary for <strong>${monthName}</strong> on the <strong>${plan.name}</strong> plan (${plan.allowance}). The full report is attached as a PDF.</p>
        <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding:6px 12px;"><strong>Total requests</strong></td><td style="padding:6px 12px;text-align:right;"><strong>${(data.total || 0).toLocaleString('en-GB')}</strong></td></tr>
            <tr><td style="padding:6px 12px;"><strong>Failed</strong></td><td style="padding:6px 12px;text-align:right;">${(data.failed || 0).toLocaleString('en-GB')}</td></tr>
            <tr><td style="padding:6px 12px;"><strong>Success rate</strong></td><td style="padding:6px 12px;text-align:right;">${rate}%</td></tr>
          </table>
        </div>
        ${rows ? `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">${rows}</table>` : ''}
        <p style="color: #9aa29c; font-size: 12px; margin-top: 20px;">You can also view or download this report any time in your dashboard under Usage Report.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 0;">&copy; 2026 James Studio. All rights reserved.</p>
        <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 5px 0;">
          <a href="https://developer.jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">developer.jamesstudio.uk</a>
        </p>
      </div>`;

    const { ok: sent } = await sendEmail(env, {
      to: user.email,
      subject: `Your ${monthName} Usage Report - James Studio`,
      html,
      attachments: [{ filename: `usage-report-${month}.pdf`, content: bytesToBase64(pdf) }]
    });
    if (!sent) return new Response('Could not send email', { status: 502 });

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Could not send report', { status: 500 });
  }
}
