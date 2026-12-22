// Cloudflare Function: Downgrade user to Free plan
// POST /functions/downgrade-plan
//
// This handles downgrading from any paid plan to Free
// Cancels Stripe subscription if exists and sends confirmation email

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id, previous_plan } = await request.json();

    if (!user_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required field: user_id' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Get user's current preferences to check for subscription
    const { data: prefs } = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}&select=*`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
      }
    }).then(r => r.json());

    const subscriptionId = prefs?.[0]?.stripe_subscription_id;
    const previousPlan = previous_plan || prefs?.[0]?.plan || 'pro';

    // Cancel Stripe subscription if exists
    if (subscriptionId) {
      const stripeSecretKey = env.STRIPE_SECRET_KEY;
      const stripeAuth = `Basic ${btoa(stripeSecretKey + ':')}`;

      await fetch(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': stripeAuth
        }
      });
    }

    // Update plan to free in database
    await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${user_id}`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        plan: 'free',
        stripe_subscription_id: null,
        updated_at: new Date().toISOString()
      })
    });

    // Get user email from Supabase auth
    const authResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${user_id}`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
      }
    });

    let email = null;
    if (authResponse.ok) {
      const userData = await authResponse.json();
      email = userData.user?.email;
    }

    // Send confirmation email
    if (email) {
      const planName = previousPlan === 'lifetime' ? 'Pro Plan - Lifetime' : 
                       previousPlan === 'enterprise' ? 'Enterprise Plan' : 'Pro Plan';
      
      await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          to: email,
          subject: 'Plan Downgraded to Free - James Studio Developer',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
              </div>
              <h1 style="color: #0b0f0c; margin-bottom: 10px;">Plan Downgraded</h1>
              <p style="color: #4a5568; line-height: 1.6;">Your James Studio ${planName} has been downgraded to the Free plan.</p>
              <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
                <h3 style="color: #0b0f0c; margin-top: 0;">Your Free Plan</h3>
                <ul style="color: #4a5568; line-height: 1.8;">
                  <li>10,000 requests per month</li>
                  <li>No layover requests</li>
                  <li>Access to all API endpoints</li>
                </ul>
              </div>
              <p style="color: #4a5568; line-height: 1.6;">${subscriptionId ? 'Your Stripe subscription has been cancelled and you will no longer be charged.' : 'You can upgrade again anytime from your Account settings.'}</p>
              <p style="color: #4a5568; line-height: 1.6;">Visit the <a href="https://developer.jamesstudio.uk/app" style="color: #16b364; text-decoration: none;">developer dashboard</a> to manage your API keys and view your usage.</p>
              <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
              <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 0;">© 2026 James Studio. All rights reserved.</p>
              <p style="color: #9aa29c; font-size: 12px; text-align: center; margin: 5px 0;">
                <a href="https://jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">jamesstudio.uk</a> | 
                <a href="https://developer.jamesstudio.uk" style="color: #9aa29c; text-decoration: none;">developer.jamesstudio.uk</a>
              </p>
            </div>
          `
        })
      });
    }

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
