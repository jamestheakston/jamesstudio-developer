// Cloudflare Function: Create Stripe Checkout Session for Pro Plan subscription
// POST /functions/create-checkout-session

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id, email } = await request.json();

    if (!user_id || !email) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: user_id, email' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Fetch user preferences to check for existing Stripe customer
    const preferencesResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}&select=stripe_customer_id`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      }
    });

    const preferences = await preferencesResponse.json();
    let customerId = preferences?.[0]?.stripe_customer_id;

    // Call Stripe REST API to create customer and subscription
    const stripeSecretKey = env.STRIPE_SECRET_KEY;
    const stripeAuth = `Basic ${btoa(stripeSecretKey + ':')}`;

    // Create customer if not exists
    if (!customerId) {
      const customerResponse = await fetch('https://api.stripe.com/v1/customers', {
        method: 'POST',
        headers: {
          'Authorization': stripeAuth,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          email: email,
          'metadata[user_id]': user_id
        })
      });

      if (!customerResponse.ok) {
        const error = await customerResponse.json();
        throw new Error(error.error?.message || 'Failed to create customer');
      }

      const customer = await customerResponse.json();
      customerId = customer.id;
    }

    // Create or retrieve price for £3.99/month
    const priceId = await getOrCreatePrice(stripeAuth);

    // Create subscription
    const params = new URLSearchParams();
    params.append('customer', customerId);
    params.append('items[0][price]', priceId);
    params.append('items[0][quantity]', '1');
    params.append('metadata[user_id]', user_id);
    params.append('description', 'Pro Plan - Monthly Subscription');
    params.append('payment_behavior', 'default_incomplete');
    params.append('payment_settings[payment_method_types][0]', 'card');
    params.append('payment_settings[save_default_payment_method]', 'on_subscription');
    params.append('expand[0]', 'latest_invoice.payment_intent');

    const subscriptionResponse = await fetch('https://api.stripe.com/v1/subscriptions', {
      method: 'POST',
      headers: {
        'Authorization': stripeAuth,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params
    });

    if (!subscriptionResponse.ok) {
      const error = await subscriptionResponse.json();
      throw new Error(error.error?.message || 'Failed to create subscription');
    }

    const subscription = await subscriptionResponse.json();

    // Update customer ID in database
    await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        stripe_customer_id: customerId,
        updated_at: new Date().toISOString()
      })
    });

    // Return client secret from the subscription's payment intent
    const clientSecret = subscription.latest_invoice?.payment_intent?.client_secret;

    if (!clientSecret) {
      throw new Error('No client secret from subscription');
    }

    return new Response(
      JSON.stringify({ clientSecret, customerId, subscriptionId: subscription.id }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Subscription creation error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function getOrCreatePrice(stripeAuth) {
  // Try to find existing price for £3.99/month recurring
  const pricesResponse = await fetch('https://api.stripe.com/v1/prices?limit=100', {
    headers: {
      'Authorization': stripeAuth
    }
  });

  if (pricesResponse.ok) {
    const prices = await pricesResponse.json();
    const existingPrice = prices.data.find(p =>
      p.unit_amount === 399 &&
      p.currency === 'gbp' &&
      p.recurring?.interval === 'month' &&
      p.recurring?.interval_count === 1
    );

    if (existingPrice) {
      return existingPrice.id;
    }
  }

  // Create new product and price
  const productResponse = await fetch('https://api.stripe.com/v1/products', {
    method: 'POST',
    headers: {
      'Authorization': stripeAuth,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      name: 'Pro Plan',
      description: '50,000 API requests per month with priority support'
    })
  });

  if (!productResponse.ok) {
    const error = await productResponse.json();
    throw new Error(error.error?.message || 'Failed to create product');
  }

  const product = await productResponse.json();

  const priceResponse = await fetch('https://api.stripe.com/v1/prices', {
    method: 'POST',
    headers: {
      'Authorization': stripeAuth,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      product: product.id,
      unit_amount: '399',
      currency: 'gbp',
      'recurring[interval]': 'month',
      'recurring[interval_count]': '1'
    })
  });

  if (!priceResponse.ok) {
    const error = await priceResponse.json();
    throw new Error(error.error?.message || 'Failed to create price');
  }

  const price = await priceResponse.json();
  return price.id;
}
