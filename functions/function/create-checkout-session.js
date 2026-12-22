// Cloudflare Function: Create Stripe Checkout Session for Pro Plan subscription
// POST /functions/create-checkout-session

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id, email, plan_type } = await request.json();

    if (!user_id || !email || !plan_type) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: user_id, email, plan_type' }),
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

    // Create or retrieve price based on plan type
    let priceId;
    if (plan_type === 'hobbyist') {
      priceId = await getOrCreateHobbyistPrice(stripeAuth);
    } else if (plan_type === 'lifetime') {
      priceId = await getOrCreateLifetimePrice(stripeAuth);
    } else if (plan_type === 'enterprise') {
      priceId = await getOrCreateEnterprisePrice(stripeAuth);
    } else {
      // Default to monthly pro
      priceId = await getOrCreateMonthlyPrice(stripeAuth);
    }

    // Create checkout session based on plan type
    let mode, successUrl;
    if (plan_type === 'lifetime') {
      mode = 'payment';
      successUrl = `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?session_id={CHECKOUT_SESSION_ID}&upgrade=lifetime_success`;
    } else if (plan_type === 'enterprise') {
      mode = 'subscription';
      successUrl = `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?session_id={CHECKOUT_SESSION_ID}&upgrade=enterprise_success`;
    } else if (plan_type === 'hobbyist') {
      mode = 'subscription';
      successUrl = `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?session_id={CHECKOUT_SESSION_ID}&upgrade=hobbyist_success`;
    } else {
      mode = 'subscription';
      successUrl = `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?session_id={CHECKOUT_SESSION_ID}&upgrade=success`;
    }

    let sessionResponse;
    try {
      sessionResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          'Authorization': stripeAuth,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          customer: customerId,
          mode: mode,
          'line_items[0][price]': priceId,
          'line_items[0][quantity]': '1',
          'metadata[user_id]': user_id,
          'metadata[plan_type]': plan_type,
          success_url: successUrl,
          cancel_url: `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?upgrade=cancelled`,
          allow_promotion_codes: 'false'
        })
      });
    } catch (error) {
      // If there's a network error, rethrow
      throw error;
    }

    // Handle "No such customer" error by creating a new customer
    if (!sessionResponse.ok) {
      const error = await sessionResponse.json();
      const errorMessage = error.error?.message || '';
      
      if (errorMessage.includes('No such customer') || errorMessage.includes('does not exist')) {
        // Clear the invalid customer ID from database
        await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}`, {
          method: 'PATCH',
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            stripe_customer_id: null,
            updated_at: new Date().toISOString()
          })
        });

        // Create a new customer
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
          const customerError = await customerResponse.json();
          throw new Error(customerError.error?.message || 'Failed to create customer');
        }

        const customer = await customerResponse.json();
        customerId = customer.id;

        // Retry checkout session with new customer ID
        sessionResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            'Authorization': stripeAuth,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: new URLSearchParams({
            customer: customerId,
            mode: mode,
            'line_items[0][price]': priceId,
            'line_items[0][quantity]': '1',
            'metadata[user_id]': user_id,
            'metadata[plan_type]': plan_type,
            success_url: successUrl,
            cancel_url: `${env.SITE_URL || 'https://developer.jamesstudio.uk'}/app?upgrade=cancelled`,
            allow_promotion_codes: 'false'
          })
        });

        if (!sessionResponse.ok) {
          const retryError = await sessionResponse.json();
          throw new Error(retryError.error?.message || 'Failed to create checkout session');
        }
      } else {
        throw new Error(errorMessage || 'Failed to create checkout session');
      }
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

async function getOrCreateHobbyistPrice(stripeAuth) {
  // Try to find existing price for £2.99/month recurring
  const pricesResponse = await fetch('https://api.stripe.com/v1/prices?limit=100', {
    headers: {
      'Authorization': stripeAuth
    }
  });

  if (pricesResponse.ok) {
    const prices = await pricesResponse.json();
    const existingPrice = prices.data.find(p =>
      p.unit_amount === 299 &&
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
      name: 'Hobbyist Plan',
      description: '25,000 API requests per month with 1,000 layover requests - Perfect for side projects'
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
      unit_amount: '299',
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

async function getOrCreateMonthlyPrice(stripeAuth) {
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

async function getOrCreateLifetimePrice(stripeAuth) {
  // Try to find existing price for £49.99 one-time
  const pricesResponse = await fetch('https://api.stripe.com/v1/prices?limit=100', {
    headers: {
      'Authorization': stripeAuth
    }
  });

  if (pricesResponse.ok) {
    const prices = await pricesResponse.json();
    const existingPrice = prices.data.find(p =>
      p.unit_amount === 4999 &&
      p.currency === 'gbp' &&
      !p.recurring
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
      name: 'Pro Plan - Lifetime',
      description: '50,000 API requests per month with 5,000 layover requests - Pay once, own forever'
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
      unit_amount: '4999',
      currency: 'gbp'
    })
  });

  if (!priceResponse.ok) {
    const error = await priceResponse.json();
    throw new Error(error.error?.message || 'Failed to create price');
  }

  const price = await priceResponse.json();
  return price.id;
}

async function getOrCreateEnterprisePrice(stripeAuth) {
  // Try to find existing price for £115.99/year
  const pricesResponse = await fetch('https://api.stripe.com/v1/prices?limit=100', {
    headers: {
      'Authorization': stripeAuth
    }
  });

  if (pricesResponse.ok) {
    const prices = await pricesResponse.json();
    const existingPrice = prices.data.find(p =>
      p.unit_amount === 11599 &&
      p.currency === 'gbp' &&
      p.recurring?.interval === 'year' &&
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
      name: 'Enterprise Plan',
      description: 'Unlimited API requests with priority support'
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
      unit_amount: '11599',
      currency: 'gbp',
      'recurring[interval]': 'year',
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
