# Stripe Integration Guide

This guide explains how to set up Stripe for the auto-purchase top-up feature in the James Studio Developer Platform.

## Prerequisites

1. A Stripe account (sign up at https://stripe.com)
2. Cloudflare Pages project with Functions enabled
3. Supabase project configured

## Step 1: Get Your Stripe API Keys

1. Log in to your Stripe Dashboard
2. Go to **Developers > API keys**
3. You'll see two key pairs:
   - **Publishable key** (starts with `pk_`) - For frontend use
   - **Secret key** (starts with `sk_`) - For backend use

For testing, use the **Test mode** keys. For production, toggle to **Live mode** and use those keys.

## Step 2: Configure Cloudflare Pages Environment Variables

Go to your Cloudflare Pages project settings:

1. Navigate to your project in Cloudflare Dashboard
2. Go to **Settings > Environment variables**
3. Add the following variables:

| Variable | Value | Description |
|----------|-------|-------------|
| `STRIPE_PUBLISHABLE_KEY` | `pk_test_...` | Your Stripe publishable key |
| `STRIPE_SECRET_KEY` | `sk_test_...` | Your Stripe secret key |
| `SUPABASE_URL` | `https://your-project.supabase.co` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `your-service-role-key` | Your Supabase service role key |

**Important:** Use test keys for development, then switch to live keys for production.

## Step 3: Install Dependencies

Since Cloudflare Functions now use npm for dependencies, install the required packages:

```bash
cd /Users/jamestheakston/Desktop/James\ Studio/Developer
npm install
```

This will install:
- `stripe` - Stripe Node.js library

## Step 4: Update Database Schema

Run the updated `schema.sql` in your Supabase SQL Editor to add the `stripe_customer_id` column:

```sql
-- stripe_customer_id on user_preferences
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_preferences' AND column_name = 'stripe_customer_id'
    ) THEN
        ALTER TABLE public.user_preferences ADD COLUMN stripe_customer_id TEXT;
    END IF;
END $$;
```

## Step 5: Deploy Changes

1. Commit all changes to Git:
```bash
git add .
git commit -m "Add Stripe integration for auto-purchase"
git push
```

2. Deploy to Cloudflare Pages (automatic if you have auto-deploy enabled, or manual via the dashboard)

## Step 6: Test the Integration

1. Open your developer dashboard
2. Go to **Account** section
3. Enable **Auto-Purchase**
4. Complete the setup flow:
   - Email verification
   - Settings (amount and threshold)
   - Terms agreement
   - Payment method (Stripe form)

5. Use Stripe test card numbers for testing:
   - **Card number:** `4242 4242 4242 4242`
   - **Expiry:** Any future date (e.g., `12/34`)
   - **CVC:** Any 3 digits (e.g., `123`)
   - **Postal code:** Any 5 digits (e.g., `12345`)

## How It Works

### Frontend (app.html)
- Stripe.js is loaded from CDN
- When user reaches Step 4 (Payment Method), `initializeStripe()` is called
- Creates a payment intent via Cloudflare Function
- Mounts Stripe Elements card input
- On submit, confirms payment with Stripe

### Backend (create-payment-intent.js)
- Cloudflare Function that creates a Stripe Payment Intent
- Checks if user has a Stripe customer ID in database
- Creates new customer if none exists
- Returns client secret for frontend to complete payment

### Database (user_preferences)
- Stores `stripe_customer_id` for future charges
- Stores `auto_purchase_enabled`, `purchase_threshold`, `purchase_amount`

## Security Notes

1. **Never commit secrets** - Stripe keys and Supabase keys are in environment variables only
2. **Service role key** - The backend uses Supabase service role key to read/write user preferences
3. **Stripe metadata** - User ID is stored in Stripe customer metadata for tracking
4. **PCI compliance** - Stripe Elements handles card data directly, so it never touches your servers

## Production Checklist

Before going live:

- [ ] Switch from Stripe test keys to live keys
- [ ] Update Cloudflare Pages environment variables with live keys
- [ ] Enable Stripe 3D Secure if required (Stripe handles this automatically)
- [ ] Set up Stripe webhooks for payment success/failure notifications (optional)
- [ ] Configure auto-purchase logic to actually charge cards when threshold is reached
- [ ] Add error handling for failed auto-charges
- [ ] Update your privacy policy to mention Stripe and card data handling

## Future Enhancements

1. **Webhook handler** - Create a Cloudflare Function to handle Stripe webhooks for payment events
2. **Auto-charge logic** - Implement the background job that checks usage and triggers charges
3. **Payment history** - Show a list of past charges in the dashboard
4. **Multiple payment methods** - Allow users to save multiple cards
5. **Subscription model** - Switch from one-time top-ups to recurring monthly charges

## Troubleshooting

### "Stripe not initialized" error
- Check that `STRIPE_PUBLISHABLE_KEY` is set in Cloudflare Pages environment variables
- Verify the key format (should start with `pk_`)

### Payment intent creation fails
- Check that `STRIPE_SECRET_KEY` is set correctly
- Verify `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured
- Check Cloudflare Function logs for detailed error messages

### Card payment fails
- Ensure you're using a valid test card number during development
- Check browser console for Stripe error messages
- Verify the payment intent amount is in cents (e.g., £10 = 1000 cents)

## Support

For Stripe-specific issues:
- Stripe Documentation: https://stripe.com/docs
- Stripe Support: https://support.stripe.com

For platform issues:
- Contact: support@jamesstudio.uk
