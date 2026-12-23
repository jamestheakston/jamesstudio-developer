// Cloudflare Pages Function: POST /internalapi/monthly-usage-reports
// Scheduled job: emails last month's usage report to every user.
// Call monthly (e.g. on the 1st) with: Authorization: Bearer <CRON_SECRET>
import { getReportData, PLANS } from '../_shared/report.js';
import { sendEmail } from '../_shared/email.js';

export async function onRequestPost({ request, env }) {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return new Response('CRON_SECRET is not configured', { status: 503 });
  }
  if (request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 });
  }

  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  try {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    if (!res.ok) throw new Error(`Admin users ${res.status}: ${await res.text()}`);
    const j = await res.json();
    const users = Array.isArray(j) ? j : (j.users || []);

    // Users who turned off monthly report emails
    const prefsRes = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?select=user_id,email_usage_reports`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    const optedOut = new Set(prefsRes.ok
      ? (await prefsRes.json()).filter(p => p.email_usage_reports === false).map(p => p.user_id)
      : []);

    let sent = 0, skipped = 0, failed = 0;
    const errors = [];
    for (const u of users) {
      try {
        if (!u.email || !u.id) { skipped++; continue; }
        // Skip users who joined after this reporting month or opted out of report emails
        if (u.created_at && u.created_at.slice(0, 7) > month) { skipped++; continue; }
        if (optedOut.has(u.id)) { skipped++; continue; }

        const data = await getReportData(env, { id: u.id }, month);
        const plan = PLANS[data.plan] || PLANS.free;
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
            <p style="color: #4a5568; line-height: 1.6;">Here is your API usage summary for <strong>${monthName}</strong> on the <strong>${plan.name}</strong> plan (${plan.allowance}).</p>
            <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr><td style="padding:6px 12px;"><strong>Total requests</strong></td><td style="padding:6px 12px;text-align:right;"><strong>${(data.total || 0).toLocaleString('en-GB')}</strong></td></tr>
                <tr><td style="padding:6px 12px;"><strong>Failed</strong></td><td style="padding:6px 12px;text-align:right;">${(data.failed || 0).toLocaleString('en-GB')}</td></tr>
                <tr><td style="padding:6px 12px;"><strong>Success rate</strong></td><td style="padding:6px 12px;text-align:right;">${rate}%</td></tr>
              </table>
            </div>
            ${rows ? `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">${rows}</table>` : ''}
            <p style="color: #9aa29c; font-size: 12px; margin-top: 20px;">You can view or download the full report any time in your dashboard under Usage Report.</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
            <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 0;">&copy; 2026 James Studio. All rights reserved.</p>
            <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 5px 0;">
              <a href="https://developer.jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">developer.jamesstudio.uk</a>
            </p>
          </div>`;

        const { ok, error } = await sendEmail(env, {
          to: u.email,
          subject: `Your ${monthName} Usage Report - James Studio`,
          html
        });
        if (ok) sent++;
        else {
          failed++;
          errors.push(`${u.email}: ${error}`);
        }
      } catch (e) {
        failed++;
        errors.push(`${u.email || u.id}: ${e?.message || e}`);
        console.error(`report email failed for ${u.id}:`, e);
      }
    }

    return new Response(JSON.stringify({ month, users: users.length, sent, skipped, failed, errors: errors.slice(0, 10) }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Batch failed', { status: 500 });
  }
}
