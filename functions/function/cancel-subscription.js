// Cloudflare Function: Cancel Stripe subscription
// POST /functions/cancel-subscription

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { subscription_id } = await request.json();

    if (!subscription_id) {
      return new Response(
        JSON.stringify({ error: 'Missing subscription_id' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Call Stripe REST API to cancel subscription
    const stripeSecretKey = env.STRIPE_SECRET_KEY;
    const stripeAuth = `Basic ${btoa(stripeSecretKey + ':')}`;

    const response = await fetch(`https://api.stripe.com/v1/subscriptions/${subscription_id}`, {
      method: 'DELETE',
      headers: {
        'Authorization': stripeAuth
      }
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error?.message || 'Failed to cancel subscription');
    }

    const subscription = await response.json();

    return new Response(
      JSON.stringify({ success: true, subscription }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Subscription cancellation error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
