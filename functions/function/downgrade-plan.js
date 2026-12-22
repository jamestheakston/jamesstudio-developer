// Cloudflare Function: Downgrade user to Free plan
// POST /functions/downgrade-plan

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id, code } = await request.json();

    if (!user_id || !code) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: user_id, code' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Verify the code
    const codeResponse = await fetch(env.SUPABASE_URL + '/rest/v1/downgrade_codes?user_id=eq.' + user_id + '&code=eq.' + code + '&select=*', {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY
      }
    });

    const codeData = await codeResponse.json();

    if (!codeData || codeData.length === 0) {
      return new Response(
        JSON.stringify({ error: 'Invalid or expired code' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const codeRecord = codeData[0];

    // Check if code is expired
    if (new Date(codeRecord.expires_at) < new Date()) {
      return new Response(
        JSON.stringify({ error: 'Code has expired' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Check if code is already used
    if (codeRecord.used_at) {
      return new Response(
        JSON.stringify({ error: 'Code has already been used' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Mark code as used
    await fetch(env.SUPABASE_URL + '/rest/v1/downgrade_codes?id=eq.' + codeRecord.id, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        used_at: new Date().toISOString()
      })
    });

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
