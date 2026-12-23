// Cloudflare Function: Downgrade user to Free plan
// POST /functions/downgrade-plan

import { sendPlanChangeEmail } from '../_shared/email.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id } = await request.json();

    if (!user_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required field: user_id' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Get user's current preferences to check for subscription
    const prefsResponse = await fetch(env.SUPABASE_URL + '/rest/v1/user_preferences?user_id=eq.' + user_id + '&select=stripe_subscription_id', {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY
      }
    });

    const prefs = await prefsResponse.json();
    const subscriptionId = prefs && prefs[0] ? prefs[0].stripe_subscription_id : null;

    // Cancel Stripe subscription if exists
    if (subscriptionId) {
      const stripeSecretKey = env.STRIPE_SECRET_KEY;
      const stripeAuth = 'Basic ' + btoa(stripeSecretKey + ':');

      await fetch('https://api.stripe.com/v1/subscriptions/' + subscriptionId, {
        method: 'DELETE',
        headers: {
          'Authorization': stripeAuth
        }
      });
    }

    // Update plan to free in database
    await fetch(env.SUPABASE_URL + '/rest/v1/user_preferences?user_id=eq.' + user_id, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        plan: 'free',
        stripe_subscription_id: null,
        updated_at: new Date().toISOString()
      })
    });

    // Best-effort downgrade confirmation email
    await sendPlanChangeEmail(env, user_id, 'free', 'downgraded');

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Plan downgrade error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
