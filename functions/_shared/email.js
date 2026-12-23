// Shared email helpers (not a route: underscore folder)
// Sends through the Supabase send-email edge function.

export const PLAN_INFO = {
  free: { name: 'Free', allowance: '10,000 requests per month' },
  hobbyist: { name: 'Hobbyist', allowance: '25,000 requests per month' },
  pro: { name: 'Pro', allowance: '50,000 requests per month' },
  lifetime: { name: 'Pro Lifetime', allowance: '50,000 requests per month' },
  enterprise: { name: 'Enterprise', allowance: '100,000 requests per day' }
};

export async function sendEmail(env, { to, subject, html, attachments }) {
  try {
    const res = await fetch(`${env.SUPABASE_URL}/functions/v1/send-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
      },
      body: JSON.stringify({ to, subject, html, ...(attachments?.length ? { attachments } : {}) })
    });
    const text = await res.text();
    if (!res.ok) {
      console.error('send-email failed:', res.status, text);
      return { ok: false, error: `${res.status}: ${text.slice(0, 300)}` };
    }
    return { ok: true };
  } catch (error) {
    console.error('send-email error:', error);
    return { ok: false, error: String(error?.message || error) };
  }
}

export function bytesToBase64(bytes) {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function usageReportEmailHtml({ monthName, planName, allowance, data }) {
  const total = data.total || 0;
  const failed = data.failed || 0;
  const okCount = total - failed;
  const rate = total ? Math.round(okCount / total * 100) : 100;
  const rows = (data.endpoints || []).map(([name, n]) =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #e2e8f0;">${name}</td><td style="padding:6px 12px;border-bottom:1px solid #e2e8f0;text-align:right;">${n.toLocaleString('en-GB')}</td></tr>`).join('');
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
        <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
      </div>
      <h1 style="color: #0b0f0c; margin-bottom: 10px;">Your ${monthName} Usage Report</h1>
      <p style="color: #4a5568; line-height: 1.6;">Here is your API usage summary for <strong>${monthName}</strong> on the <strong>${planName}</strong> plan (${allowance}).</p>
      <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding:6px 12px;"><strong>Total requests</strong></td><td style="padding:6px 12px;text-align:right;"><strong>${total.toLocaleString('en-GB')}</strong></td></tr>
          <tr><td style="padding:6px 12px;"><strong>Failed</strong></td><td style="padding:6px 12px;text-align:right;">${failed.toLocaleString('en-GB')}</td></tr>
          <tr><td style="padding:6px 12px;"><strong>Success rate</strong></td><td style="padding:6px 12px;text-align:right;">${rate}%</td></tr>
        </table>
      </div>
      ${rows ? `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">${rows}</table>` : ''}
      <p style="color: #4a5568; line-height: 1.6; margin-top: 20px;">View or download the full report in your dashboard:</p>
      <p style="margin: 10px 0;"><a href="https://developer.jamesstudio.uk/app.html?section=invoices" style="display: inline-block; background: #16b364; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 6px; font-weight: bold;">Open Usage Report</a></p>
      <p style="color: #9aa29c; font-size: 12px;">Or go to <a href="https://developer.jamesstudio.uk/app.html?section=invoices" style="color: #16b364;">developer.jamesstudio.uk</a> &rarr; Usage Report.</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
      <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 0;">&copy; 2026 James Studio. All rights reserved.</p>
      <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 5px 0;">
        <a href="https://developer.jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">developer.jamesstudio.uk</a>
      </p>
    </div>`;
}

// Whether the user wants usage report emails (default on; missing prefs/columns = on)
export async function usageReportsEnabled(env, userId) {
  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}&select=email_usage_reports`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    if (!res.ok) return true;
    const prefs = await res.json();
    return !(prefs[0] && prefs[0].email_usage_reports === false);
  } catch {
    return true;
  }
}

// Dedupe helpers for usage report emails (one per user per month).
// If the table doesn't exist yet, checks return false and marks are ignored,
// so emails keep sending rather than breaking.
export async function reportEmailSent(env, userId, month) {
  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/report_email_log?user_id=eq.${userId}&month=eq.${month}&select=user_id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    if (!res.ok) return false;
    return (await res.json()).length > 0;
  } catch {
    return false;
  }
}

export async function markReportEmailSent(env, userId, month) {
  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    await fetch(`${env.SUPABASE_URL}/rest/v1/report_email_log`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates'
      },
      body: JSON.stringify({ user_id: userId, month })
    });
  } catch {}
}

export async function getUserEmail(env, userId) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }
  });
  if (!res.ok) return null;
  const j = await res.json();
  return j?.email || j?.user?.email || null;
}

const emailShell = (title, bodyHtml) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
    <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
      <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
    </div>
    <h1 style="color: #0b0f0c; margin-bottom: 10px;">${title}</h1>
    ${bodyHtml}
    <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
    <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 0;">&copy; 2026 James Studio. All rights reserved.</p>
    <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 5px 0;">
      <a href="https://jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">jamesstudio.uk</a> |
      <a href="https://developer.jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">developer.jamesstudio.uk</a>
    </p>
  </div>`;

// Best-effort plan change notification. Never throws.
// Respects the user's email_plan_changes preference (default on).
export async function sendPlanChangeEmail(env, userId, plan, action) {
  try {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const prefRes = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}&select=email_plan_changes`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }
    });
    if (prefRes.ok) {
      const prefs = await prefRes.json();
      if (prefs[0] && prefs[0].email_plan_changes === false) return;
    }
    const email = await getUserEmail(env, userId);
    if (!email) return;
    const info = PLAN_INFO[plan] || PLAN_INFO.free;
    const upgraded = action === 'upgraded';
    const title = upgraded ? `Welcome to James Studio ${info.name}` : 'Your plan has changed';
    const body = upgraded
      ? `<p style="color: #4a5568; line-height: 1.6;">Your James Studio plan is now <strong>${info.name}</strong> with ${info.allowance}.</p>`
      : `<p style="color: #4a5568; line-height: 1.6;">Your James Studio plan has been changed to <strong>${info.name}</strong> with ${info.allowance}.</p>`;
    await sendEmail(env, {
      to: email,
      subject: upgraded ? `Welcome to James Studio ${info.name}` : 'Your James Studio plan has changed',
      html: emailShell(title, body)
    });
  } catch (error) {
    console.error('plan change email failed:', error);
  }
}
