// Cloudflare Function: Return Stripe configuration
// GET /functions/stripe-config

export async function onRequestGet(context) {
  const { env } = context;

  return new Response(
    JSON.stringify({
      publishableKey: env.STRIPE_PUBLISHABLE_KEY || ''
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}
