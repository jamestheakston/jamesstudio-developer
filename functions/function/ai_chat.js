// ai_chat - Send a message to the James Studio AI
export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get('authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const body = await request.json();
  const { message, conversation_id } = body;

  if (!message) {
    return new Response(JSON.stringify({ message: 'The request body is missing a required parameter: message', error_code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const apiKey = authHeader.replace('Bearer ', '');
  const supabaseUrl = env.SUPABASE_URL || 'https://pkqkqijmohbvfxxnzhyy.supabase.co';
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || 'YOUR_SERVICE_ROLE_KEY';
  
  try {
    // Validate API key
    const validateResponse = await fetch(`${supabaseUrl}/rest/v1/api_keys?key_value=eq.${apiKey}&is_active=eq.true&select=id,user_id`, {
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`
      }
    });

    const keys = await validateResponse.json();

    if (!keys || keys.length === 0) {
      return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const keyId = keys[0].id;
    const userId = keys[0].user_id;

    // Get or create conversation
    let convId = conversation_id;
    if (!convId) {
      const createConvResponse = await fetch(`${supabaseUrl}/rest/v1/conversations`, {
        method: 'POST',
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          user_id: userId,
          title: message.substring(0, 50) + (message.length > 50 ? '...' : '')
        })
      });
      const newConv = await createConvResponse.json();
      convId = newConv.id;
    }

    // Store user message
    await fetch(`${supabaseUrl}/rest/v1/messages`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        conversation_id: convId,
        role: 'user',
        content: message
      })
    });

    // Mock AI response - replace with actual AI integration
    const responses = [
      "I'd be happy to help you with that!",
      "That's a great question. Let me look into it.",
      "Thanks for reaching out! Here's what I found...",
      "I understand. Here's my recommendation.",
    ];

    const aiResponse = responses[Math.floor(Math.random() * responses.length)];

    // Store AI response
    await fetch(`${supabaseUrl}/rest/v1/messages`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        conversation_id: convId,
        role: 'assistant',
        content: aiResponse
      })
    });

    // Log usage
    await fetch(`${supabaseUrl}/rest/v1/api_usage`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        api_key_id: keyId,
        function_name: 'ai_chat',
        status: 'success'
      })
    });

    // Increment request count
    await fetch(`${supabaseUrl}/rest/v1/rpc/increment_request_count`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_key_value: apiKey })
    });

    return new Response(JSON.stringify({
      message: aiResponse,
      conversation_id: convId,
      timestamp: new Date().toISOString()
    }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ message: 'Something went wrong on our side.', error_code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
