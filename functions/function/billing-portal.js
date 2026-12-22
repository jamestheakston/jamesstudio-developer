// Cloudflare Pages Function: POST /function/billing-portal
export async function onRequestPost({ request, env }) {
  const fail = (error, status) => Response.json({ error }, { status });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const supabase = (path, token = key) => fetch(env.SUPABASE_URL + path, {
    headers: { apikey: key, Authorization: `Bearer ${token}` }
  });
  const stripe = async (path, params) => {
    const res = await fetch('https://api.stripe.com/v1/' + path, {
      method: params ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
      body: params && new URLSearchParams(params)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message);
    return data;
  };

  try {
    const token = request.headers.get('Authorization')?.replace('Bearer ', '');
    if (!token) return fail('Sign in again to manage billing.', 401);
    const auth = await supabase('/auth/v1/user', token);
    if (!auth.ok) return fail('Sign in again to manage billing.', 401);
    const user = await auth.json();

    const res = await supabase(`/rest/v1/user_preferences?user_id=eq.${user.id}&select=stripe_subscription_id`);
    if (!res.ok) throw new Error(await res.text());
    const subscriptionId = (await res.json())[0]?.stripe_subscription_id;
    if (!subscriptionId) return fail('There is no subscription on this account.', 404);

    const { customer } = await stripe(`subscriptions/${encodeURIComponent(subscriptionId)}`);
    const session = await stripe('billing_portal/sessions', {
      customer,
      return_url: new URL('/app', request.url).href
    });
    return Response.json({ url: session.url });
  } catch (error) {
    console.error(error);
    return fail('Billing could not be opened. Try again shortly.', 500);
  }
}
