// Cloudflare Function: Create Stripe Payment Intent
// POST /functions/create-payment-intent

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { amount, currency, user_id } = await request.json();

    if (!amount || !currency || !user_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: amount, currency, user_id' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Create or get Stripe customer via Supabase
    const { data: preferences } = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}&select=stripe_customer_id`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      }
    }).then(r => r.json());

    let customerId = preferences?.[0]?.stripe_customer_id;

    if (!customerId) {
      // Create new customer via Stripe API
      const customerResponse = await fetch('https://api.stripe.com/v1/customers', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          'metadata[user_id]': user_id
        })
      });

      if (!customerResponse.ok) {
        const error = await customerResponse.text();
        throw new Error(`Failed to create customer: ${error}`);
      }

      const customer = await customerResponse.json();
      customerId = customer.id;

      // Save customer ID to database
      await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences`, {
        method: 'POST',
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'resolution=ignore-duplicates'
        },
        body: JSON.stringify({
          user_id,
          stripe_customer_id: customerId
        })
      });
    }

    // Create payment intent via Stripe API
    const paymentIntentResponse = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        amount: amount.toString(),
        currency,
        customer: customerId,
        'automatic_payment_methods[enabled]': 'true',
        'metadata[user_id]': user_id
      })
    });

    if (!paymentIntentResponse.ok) {
      const error = await paymentIntentResponse.text();
      throw new Error(`Failed to create payment intent: ${error}`);
    }

    const paymentIntent = await paymentIntentResponse.json();

    return new Response(
      JSON.stringify({ clientSecret: paymentIntent.client_secret, customerId }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Payment intent creation error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
