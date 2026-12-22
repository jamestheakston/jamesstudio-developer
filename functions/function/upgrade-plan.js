// Cloudflare Function: Fallback plan upgrade for when webhook fails
// POST /functions/upgrade-plan
//
// This is called when user returns from Stripe Checkout as a fallback
// in case the webhook didn't update the plan in the database

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id, plan, session_id } = await request.json();

    console.log('upgrade-plan called:', { user_id, plan, session_id });

    if (!user_id || !plan) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: user_id, plan' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Validate plan
    const validPlans = ['free', 'pro', 'lifetime', 'enterprise'];
    if (!validPlans.includes(plan)) {
      return new Response(
        JSON.stringify({ error: 'Invalid plan' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Get the Stripe session to verify it was successful and get customer ID
    const stripeSecretKey = env.STRIPE_SECRET_KEY;
    const stripeAuth = `Basic ${btoa(stripeSecretKey + ':')}`;

    let customerId = null;
    let subscriptionId = null;

    if (session_id) {
      const sessionResponse = await fetch(`https://api.stripe.com/v1/checkout/sessions/${session_id}`, {
        headers: {
          'Authorization': stripeAuth
        }
      });

      if (sessionResponse.ok) {
        const session = await sessionResponse.json();
        if (session.payment_status === 'paid' || session.status === 'complete') {
          customerId = session.customer;
          subscriptionId = session.subscription || null;
        } else {
          return new Response(
            JSON.stringify({ error: 'Session not paid' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
    }

    // Update user's plan in database
    const updateBody = {
      plan: plan,
      updated_at: new Date().toISOString()
    };

    if (customerId) {
      updateBody.stripe_customer_id = customerId;
    }

    if (subscriptionId) {
      updateBody.stripe_subscription_id = subscriptionId;
    }

    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(updateBody)
    });

    console.log('Supabase update response status:', response.status);
    const responseText = await response.text();
    console.log('Supabase update response body:', responseText);

    if (!response.ok) {
      const error = JSON.parse(responseText);
      throw new Error(error.message || 'Failed to update plan');
    }

    return new Response(
      JSON.stringify({ success: true, plan }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Plan upgrade error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
