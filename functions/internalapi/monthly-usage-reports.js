// Cloudflare Pages Function: POST /internalapi/monthly-usage-reports
// Scheduled job: emails last month's usage report to every user.
// Call monthly (e.g. on the 1st) with: Authorization: Bearer <CRON_SECRET>
import { getReportData, PLANS } from '../_shared/report.js';
import { sendEmail, usageReportEmailHtml, markReportEmailSent } from '../_shared/email.js';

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

    // Users who already received this month's report email (e.g. by generating it)
    const logRes = await fetch(`${env.SUPABASE_URL}/rest/v1/report_email_log?month=eq.${month}&select=user_id`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    const alreadySent = new Set(logRes.ok ? (await logRes.json()).map(r => r.user_id) : []);

    let sent = 0, skipped = 0, failed = 0;
    const errors = [];
    for (const u of users) {
      try {
        if (!u.email || !u.id) { skipped++; continue; }
        // Skip users who joined after this reporting month or opted out of report emails
        if (u.created_at && u.created_at.slice(0, 7) > month) { skipped++; continue; }
        if (optedOut.has(u.id) || alreadySent.has(u.id)) { skipped++; continue; }

        const data = await getReportData(env, { id: u.id }, month);
        const plan = PLANS[data.plan] || PLANS.free;
        const html = usageReportEmailHtml({ monthName, planName: plan.name, allowance: plan.allowance, data });

        const { ok, error } = await sendEmail(env, {
          to: u.email,
          subject: `Your ${monthName} Usage Report - James Studio`,
          html
        });
        if (ok) {
          sent++;
          await markReportEmailSent(env, u.id, month);
        } else {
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
