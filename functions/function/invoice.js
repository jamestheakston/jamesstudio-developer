// Cloudflare Pages Function: GET /function/invoice?month=YYYY-MM
import { getReportData, makePdf } from '../_shared/report.js';

export async function onRequestGet({ request, env }) {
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
    return new Response(pdf, {
      headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    console.error(error);
    return new Response('Could not create report', { status: 500 });
  }
}
