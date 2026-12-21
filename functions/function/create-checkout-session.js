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

    // Call Stripe REST API to create customer and checkout session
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

    // Create checkout session with subscription mode
    const sessionResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        'Authorization': stripeAuth,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        customer: customerId,
        mode: 'subscription',
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        'metadata[user_id]': user_id,
        success_url: `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?session_id={CHECKOUT_SESSION_ID}&upgrade=success`,
        cancel_url: `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?upgrade=cancelled`,
        allow_promotion_codes: 'false'
      })
    });

    if (!sessionResponse.ok) {
      const error = await sessionResponse.json();
      throw new Error(error.error?.message || 'Failed to create checkout session');
    }

    const session = await sessionResponse.json();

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

    return new Response(
      JSON.stringify({ url: session.url, sessionId: session.id }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Checkout session creation error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function getOrCreatePrice(stripeAuth) {
  // Try to find existing price for £0.99/month recurring (Long Distance Sale)
  const pricesResponse = await fetch('https://api.stripe.com/v1/prices?limit=100', {
    headers: {
      'Authorization': stripeAuth
    }
  });

  if (pricesResponse.ok) {
    const prices = await pricesResponse.json();
    const existingPrice = prices.data.find(p =>
      p.unit_amount === 99 &&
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
      name: 'Pro Plan - Long Distance Sale',
      description: '50,000 API requests per month with 5,000 layover requests'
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
      unit_amount: '99',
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
