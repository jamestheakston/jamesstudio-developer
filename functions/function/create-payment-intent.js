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

    // Initialize Stripe with secret key from environment variable
    // Note: In Cloudflare Pages Functions, you need to install stripe as a dependency
    // Use: npm install stripe @types/stripe
    const Stripe = (await import('stripe')).default;
    const stripe = new Stripe(env.STRIPE_SECRET_KEY);

    // Create or get Stripe customer
    const { data: preferences } = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}&select=stripe_customer_id`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      }
    }).then(r => r.json());

    let customerId = preferences?.[0]?.stripe_customer_id;

    if (!customerId) {
      // Create new customer
      const customer = await stripe.customers.create({
        metadata: { user_id }
      });
      customerId = customer.id;
    }

    // Create payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency,
      customer: customerId,
      automatic_payment_methods: {
        enabled: true
      },
      metadata: {
        user_id
      }
    });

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
