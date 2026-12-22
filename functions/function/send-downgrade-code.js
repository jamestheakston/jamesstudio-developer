// Cloudflare Function: Send downgrade confirmation code via email
// POST /functions/send-downgrade-code

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const { user_id } = await request.json();

    if (!user_id) {
      return new Response(
        JSON.stringify({ error: 'Missing required field: user_id' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Generate a 6-digit confirmation code
    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // Store the code in Supabase with expiration (15 minutes)
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await fetch(env.SUPABASE_URL + '/rest/v1/downgrade_codes', {
      method: 'POST',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        user_id: user_id,
        code: code,
        expires_at: expiresAt
      })
    });

    // Get user email from Supabase auth
    const authResponse = await fetch(env.SUPABASE_URL + '/auth/v1/admin/users/' + user_id, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY
      }
    });

    let email = null;
    if (authResponse.ok) {
      const userData = await authResponse.json();
      if (userData && userData.user && userData.user.email) {
        email = userData.user.email;
      }
    }

    // Send email with confirmation code
    if (email) {
      await fetch('https://pkqkqijmohbvfxxnzhyy.supabase.co/functions/v1/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          to: email,
          subject: 'Confirm Plan Downgrade - James Studio Developer',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background: linear-gradient(135deg, #16b364, #10b981); padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                <span style="font-size: 48px; font-weight: bold; color: white; display: inline-block;">J</span>
              </div>
              <h1 style="color: #0b0f0c; margin-bottom: 10px;">Confirm Plan Downgrade</h1>
              <p style="color: #4a5568; line-height: 1.6;">You requested to downgrade your plan to Free. Please confirm this action by entering the code below in the developer dashboard.</p>
              <div style="background: #f7fafc; padding: 30px; border-radius: 8px; margin: 20px 0; text-align: center;">
                <div style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #0b0f0c;">` + code + `</div>
              </div>
              <p style="color: #4a5568; line-height: 1.6;">This code will expire in 15 minutes.</p>
              <p style="color: #4a5568; line-height: 1.6;">If you did not request this downgrade, please ignore this email.</p>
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
    console.error('Send downgrade code error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
