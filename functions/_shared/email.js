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
