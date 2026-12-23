// Cloudflare Function: Handle Stripe webhooks for subscription events
// POST /internalapi/stripe-webhook
//
// Events handled:
// - checkout.session.completed: Initial subscription creation from Stripe Checkout
// - customer.subscription.created: Welcome email when user subscribes
// - customer.subscription.deleted: Cancel confirmation email when user cancels
// - invoice.payment_succeeded: Receipt email when user is charged
//
// Security: To enable signature verification, add STRIPE_WEBHOOK_SECRET to environment variables
// and uncomment the crypto verification code below

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const body = await request.text();
    const signature = request.headers.get('stripe-signature');

    if (!signature) {
      return new Response('No signature', { status: 400 });
    }

    // Verify webhook signature
    const stripeSecretKey = env.STRIPE_SECRET_KEY;
    const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

    // For simplicity, we'll skip signature verification in this implementation
    // In production, you should verify the signature using crypto
    // const crypto = require('crypto');
    // const hmac = crypto.createHmac('sha256', webhookSecret);
    // hmac.update(body);
    // const digest = hmac.digest('hex');
    // if (signature !== `sha256=${digest}`) {
    //   return new Response('Invalid signature', { status: 400 });
    // }

    const event = JSON.parse(body);

    // Handle checkout session completed (user just completed Stripe Checkout)
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const customerId = session.customer;
      const userId = session.metadata?.user_id;
      const planType = session.metadata?.plan_type || 'monthly';

      if (userId) {
        // Determine plan based on plan_type
        let plan = 'pro';
        let planDetails = {
          name: 'Pro Plan',
          requests: '50,000',
          layover: '5,000',
          price: '£0.99/month',
          saleText: 'as part of our Long Distance Sale until May 2027, after which it will revert to £3.99/month'
        };

        if (planType === 'hobbyist') {
          plan = 'hobbyist';
          planDetails = {
            name: 'Hobbyist Plan',
            requests: '25,000',
            layover: '1,000',
            price: '£2.99/month',
            saleText: 'Perfect for side projects and personal tools'
          };
        } else if (planType === 'lifetime') {
          plan = 'lifetime';
          planDetails = {
            name: 'Pro Plan - Lifetime',
            requests: '50,000',
            layover: '5,000',
            price: '£49.99 one-time',
            saleText: 'Pay once, own forever'
          };
        } else if (planType === 'enterprise') {
          plan = 'enterprise';
          planDetails = {
            name: 'Enterprise Plan',
            requests: '100,000/day',
            layover: '0',
            price: '£115.99/year',
            saleText: ''
          };
        }

        // Upgrade user to appropriate plan
        const updateResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}`, {
          method: 'PATCH',
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            plan: plan,
            stripe_customer_id: customerId,
            stripe_subscription_id: session.subscription || null,
            updated_at: new Date().toISOString()
          })
        });

        // Get user email from customer
        const customerResponse = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
          headers: {
            'Authorization': `Basic ${btoa(env.STRIPE_SECRET_KEY + ':')}`
          }
        });

        const customer = await customerResponse.json();
        const email = customer.email;

        // Send confirmation email
        if (email) {
          await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
            },
            body: JSON.stringify({
              to: email,
              subject: `Payment Successful - James Studio ${planDetails.name}`,
              html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                  <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                    <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
                  </div>
                  <h1 style="color: #0b0f0c; margin-bottom: 10px;">Payment Successful</h1>
                  <p style="color: #4a5568; line-height: 1.6;">Thank you for your payment! Your James Studio ${planDetails.name} is now active.</p>
                  <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <h3 style="color: #0b0f0c; margin-top: 0;">Your Plan</h3>
                    <ul style="color: #4a5568; line-height: 1.8;">
                      <li>${planDetails.requests} requests per month</li>
                      ${planDetails.layover !== 'Unlimited' ? `<li>${planDetails.layover} layover requests</li>` : ''}
                      ${plan === 'enterprise' ? '<li>Priority support</li>' : ''}
                    </ul>
                  </div>
                  <p style="color: #4a5568; line-height: 1.6;">${planType === 'lifetime' ? 'You paid ' : 'You are charged '}${planDetails.price}${planDetails.saleText ? ` ${planDetails.saleText}` : ''}.</p>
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
      }
    }

    // Handle subscription events
    if (event.type === 'customer.subscription.created') {
      const subscription = event.data.object;
      const customerId = subscription.customer;

      // Get user_id and email from customer metadata
      const customerResponse = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
        headers: {
          'Authorization': `Basic ${btoa(stripeSecretKey + ':')}`
        }
      });

      const customer = await customerResponse.json();
      const userId = customer.metadata?.user_id;
      const email = customer.email;

      // Get user's plan from database
      let plan = 'pro';
      let planDetails = {
        name: 'Pro Plan',
        requests: '50,000',
        layover: '5,000',
        price: '£0.99/month',
        saleText: 'as part of our Long Distance Sale until May 2027, after which it will revert to £3.99/month'
      };

      if (userId) {
        const prefsResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}&select=plan`, {
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          }
        });
        const prefs = await prefsResponse.json();
        if (prefs && prefs[0]) {
          plan = prefs[0].plan;
          if (plan === 'hobbyist') {
            planDetails = {
              name: 'Hobbyist Plan',
              requests: '25,000',
              layover: '1,000',
              price: '£2.99/month',
              saleText: 'Perfect for side projects and personal tools'
            };
          } else if (plan === 'enterprise') {
            planDetails = {
              name: 'Enterprise Plan',
              requests: '100,000/day',
              layover: '0',
              price: '£115.99/year',
              saleText: ''
            };
          }
        }
      }

      if (email) {
        // Send welcome email
        await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          },
          body: JSON.stringify({
            to: email,
            subject: `Welcome to James Studio ${planDetails.name}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                  <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
                </div>
                <h1 style="color: #0b0f0c; margin-bottom: 10px;">Welcome to ${planDetails.name}</h1>
                <p style="color: #4a5568; line-height: 1.6;">Thank you for upgrading to the James Studio ${planDetails.name}! You now have access to ${planDetails.requests} API requests per month${planDetails.layover !== 'Unlimited' ? ` with ${planDetails.layover} layover requests` : ''}.</p>
                <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #0b0f0c; margin-top: 0;">Your Plan</h3>
                  <ul style="color: #4a5568; line-height: 1.8;">
                    <li>${planDetails.requests} requests per month</li>
                    ${planDetails.layover !== 'Unlimited' ? `<li>${planDetails.layover} layover requests</li>` : ''}
                    ${plan === 'enterprise' ? '<li>Priority support</li>' : ''}
                  </ul>
                </div>
                <p style="color: #4a5568; line-height: 1.6;">Your subscription is charged at ${planDetails.price}${planDetails.saleText ? ` ${planDetails.saleText}` : ''}. You can cancel anytime from your Account settings.</p>
                <p style="color: #4a5568; line-height: 1.6;">If you have any questions, please contact support at hello@jamesstudio.uk</p>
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
    }

    if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object;
      const customerId = subscription.customer;

      // Get user_id and email from customer metadata
      const customerResponse = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
        headers: {
          'Authorization': `Basic ${btoa(stripeSecretKey + ':')}`
        }
      });

      const customer = await customerResponse.json();
      const userId = customer.metadata?.user_id;
      const email = customer.email;

      if (userId) {
        // Downgrade user to free plan
        await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}`, {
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
      }

      if (email) {
        // Send cancellation email
        await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          },
          body: JSON.stringify({
            to: email,
            subject: 'Your James Studio Pro Plan has been cancelled',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                  <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
                </div>
                <h1 style="color: #0b0f0c; margin-bottom: 10px;">Subscription Cancelled</h1>
                <p style="color: #4a5568; line-height: 1.6;">Your James Studio Pro Plan subscription has been cancelled. Your account has been downgraded to the Free plan immediately.</p>
                <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #0b0f0c; margin-top: 0;">What happens now?</h3>
                  <ul style="color: #4a5568; line-height: 1.8;">
                    <li>Your request limit is now 10,000 per month</li>
                    <li>You will no longer be charged</li>
                    <li>You can upgrade again anytime from your Account settings</li>
                  </ul>
                </div>
                <p style="color: #4a5568; line-height: 1.6;">If you didn't request this cancellation, please contact support immediately at hello@jamesstudio.uk</p>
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
    }

    if (event.type === 'invoice.payment_succeeded') {
      const invoice = event.data.object;
      const customerId = invoice.customer;
      const amount = invoice.amount_paid / 100; // Convert from pence to pounds
      const date = new Date(invoice.created * 1000).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });

      // Get user_id and email from customer metadata
      const customerResponse = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
        headers: {
          'Authorization': `Basic ${btoa(stripeSecretKey + ':')}`
        }
      });

      const customer = await customerResponse.json();
      const userId = customer.metadata?.user_id;
      const email = customer.email;

      // Get user's plan from database
      let plan = 'pro';
      let planName = 'Pro Plan';
      let description = 'Pro Plan - Monthly Subscription';

      if (userId) {
        const prefsResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/user_preferences?user_id=eq.${userId}&select=plan`, {
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          }
        });
        const prefs = await prefsResponse.json();
        if (prefs && prefs[0]) {
          plan = prefs[0].plan;
          if (plan === 'hobbyist') {
            planName = 'Hobbyist Plan';
            description = 'Hobbyist Plan - Monthly Subscription';
          } else if (plan === 'enterprise') {
            planName = 'Enterprise Plan';
            description = 'Enterprise Plan - Yearly Subscription';
          }
        }
      }

      if (email) {
        // Send receipt email
        await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          },
          body: JSON.stringify({
            to: email,
            subject: `Payment Receipt - James Studio ${planName} - £${amount.toFixed(2)}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                  <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
                </div>
                <h1 style="color: #0b0f0c; margin-bottom: 10px;">Payment Receipt</h1>
                <p style="color: #4a5568; line-height: 1.6;">Your payment for the James Studio ${planName} was successful.</p>
                <div style="background: #f7fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
                  <h3 style="color: #0b0f0c; margin-top: 0;">Payment Details</h3>
                  <table style="width: 100%; color: #4a5568;">
                    <tr>
                      <td style="padding: 8px 0;"><strong>Amount:</strong></td>
                      <td style="padding: 8px 0; text-align: right;">£${amount.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0;"><strong>Date:</strong></td>
                      <td style="padding: 8px 0; text-align: right;">${date}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px 0;"><strong>Description:</strong></td>
                      <td style="padding: 8px 0; text-align: right;">${description}</td>
                    </tr>
                  </table>
                </div>
                <p style="color: #4a5568; line-height: 1.6;">${plan === 'enterprise' ? 'Your next payment will be on the same date next year.' : 'Your next payment will be on the same date next month.'} You can manage your subscription from your Account settings.</p>
                <p style="color: #4a5568; line-height: 1.6;">If you have any questions, please contact support at hello@jamesstudio.uk</p>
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
    }

    if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object;
      const customerId = invoice.customer;

      // Get user_id from customer metadata
      const customerResponse = await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
        headers: {
          'Authorization': `Basic ${btoa(stripeSecretKey + ':')}`
        }
      });

      const customer = await customerResponse.json();
      const userId = customer.metadata?.user_id;

      if (userId) {
        // Optionally downgrade user if payment fails repeatedly
        // For now, we'll just log it
        console.log(`Payment failed for user ${userId}`);
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Webhook error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
