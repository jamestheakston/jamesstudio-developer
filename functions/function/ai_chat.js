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

  const apiKey = authHeader.replace('Bearer ', '');

  const requestStartTime = Date.now();  const supabaseUrl = env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    // Validate API key
    const validateResponse = await fetch(`${supabaseUrl}/rest/v1/api_keys?key_value=eq.${apiKey}&is_active=eq.true&select=id,user_id,restriction_mode,allowed_origins`, {
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`
      }
    });

    if (!validateResponse.ok) {
      const errorText = await validateResponse.text();
      return new Response(JSON.stringify({
        message: `Failed to validate API key: Supabase returned ${validateResponse.status}`,
        error_code: 500,
        function: 'ai_chat',
        details: errorText
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    let keys;
    try {
      keys = await validateResponse.json();
    } catch (jsonError) {
      return new Response(JSON.stringify({
        message: `Failed to parse API key validation response: ${jsonError.message}`,
        error_code: 500,
        function: 'ai_chat',
        details: jsonError.stack || jsonError.toString()
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (!keys || keys.length === 0) {
      return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const keyId = keys[0].id;
    const userId = keys[0].user_id;
    const restrictionMode = keys[0].restriction_mode || 'unrestricted';
    const allowedOrigins = keys[0].allowed_origins || [];

    // Check if user has auto-block enabled (block at 10,000 instead of 15,000)
    let autoBlockAtLimit = false;
    try {
      const prefResponse = await fetch(`${supabaseUrl}/rest/v1/user_preferences?user_id=eq.${userId}&select=auto_block_at_limit`, {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      });
      if (prefResponse.ok) {
        const prefs = await prefResponse.json();
        if (prefs && prefs.length > 0) {
          autoBlockAtLimit = prefs[0].auto_block_at_limit || false;
        }
      }
    } catch (e) {
      console.error('Error fetching user preferences:', e);
    }

    // Check origin restriction
    if (restrictionMode === 'restricted') {
      const origin = request.headers.get('origin') || request.headers.get('referer') || null;
      if (origin) {
        const originDomain = new URL(origin).hostname;
        const isAllowed = allowedOrigins.some(allowed => {
          try {
            return new URL(allowed).hostname === originDomain;
          } catch {
            return allowed === originDomain;
          }
        });

        if (!isAllowed) {
          return new Response(JSON.stringify({ message: 'This API key is restricted to specific origins.', error_code: 403 }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      }
    }

    // Check monthly usage limit (15,000 requests per month)
    const usageCheckResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/check_monthly_usage`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({ p_user_id: userId })
    });

    let monthlyUsage = 0;
    if (usageCheckResponse.ok) {
      try {
        const usageData = await usageCheckResponse.json();
        monthlyUsage = Array.isArray(usageData) ? (usageData[0] || 0) : (usageData || 0);
      } catch (e) {
        console.error('Error parsing usage check response:', e);
      }
    }

    const limit = autoBlockAtLimit ? 10000 : 15000;

    if (monthlyUsage >= limit) {
      return new Response(JSON.stringify({
        message: `Monthly usage limit exceeded. You have reached the ${limit.toLocaleString()} request limit for this month.`,
        error_code: 429
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    let body;
    try {
      body = await request.json();
    } catch (jsonError) {
      return new Response(JSON.stringify({ message: 'Invalid JSON in request body', error_code: 400 }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const { message, conversation_id, _secret } = body;

    if (!message || typeof message !== 'string') {
      return new Response(JSON.stringify({ message: 'Message is required and must be a string', error_code: 400 }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    let conversation;
    let secretCode;

    // Check if resuming a conversation
    if (conversation_id) {
      if (!_secret || !_secret.code) {
        return new Response(JSON.stringify({ message: 'Secret code is required to resume a conversation', error_code: 400 }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Validate conversation and secret
      const convResponse = await fetch(`${supabaseUrl}/rest/v1/conversations?id=eq.${conversation_id}&user_id=eq.${userId}&select=id,secret_code`, {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      });

      if (!convResponse.ok) {
        const errorText = await convResponse.text();
        return new Response(JSON.stringify({
          message: `Failed to fetch conversation: Supabase returned ${convResponse.status}`,
          error_code: 500,
          function: 'ai_chat',
          details: errorText
        }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      let convs;
      try {
        convs = await convResponse.json();
      } catch (jsonError) {
        return new Response(JSON.stringify({
          message: `Failed to parse conversation fetch response: ${jsonError.message}`,
          error_code: 500,
          function: 'ai_chat',
          details: jsonError.stack || jsonError.toString()
        }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (!convs || convs.length === 0) {
        return new Response(JSON.stringify({ message: 'Conversation not found', error_code: 404 }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (convs[0].secret_code !== _secret.code) {
        return new Response(JSON.stringify({ message: 'Invalid secret code', error_code: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      conversation = convs[0];
      secretCode = _secret.code;

      // Fetch conversation history
      const msgsResponse = await fetch(`${supabaseUrl}/rest/v1/messages?conversation_id=eq.${conversation_id}&order=created_at`, {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      });

      let messages;
      try {
        messages = await msgsResponse.json();
      } catch (jsonError) {
        console.error('Error parsing messages from Supabase:', jsonError);
        messages = [];
      }
    } else {
      // Create new conversation
      secretCode = Math.random().toString(36).substring(2, 12).toUpperCase();

      const createConvResponse = await fetch(`${supabaseUrl}/rest/v1/conversations`, {
        method: 'POST',
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        },
      const responseTime = Date.now() - requestStartTime;        body: JSON.stringify({
          user_id: userId,
          title: message.substring(0, 50),
          secret_code: secretCode
        })
      });

      if (!createConvResponse.ok) {
        const errorText = await createConvResponse.text();
        return new Response(JSON.stringify({
          message: `Failed to create conversation: Supabase returned ${createConvResponse.status}`,
          error_code: 500,
          function: 'ai_chat',
          details: errorText
        }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      let newConvs;
      try {
        newConvs = await createConvResponse.json();
      } catch (jsonError) {
        return new Response(JSON.stringify({
          message: `Failed to parse conversation creation response: ${jsonError.message}`,
          error_code: 500,
          function: 'ai_chat',
          details: jsonError.stack || jsonError.toString()
        }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      conversation = newConvs[0];
    }

    // Store user message
    await fetch(`${supabaseUrl}/rest/v1/messages`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({
        conversation_id: conversation.id,
        role: 'user',
        content: message
      })
    });

    // Build messages array for Groq API
    let apiMessages = [
      {
        role: 'system',
        content: `You are James Studio's assistant (UK web dev agency). Be concise, professional, and helpful.

Site info: jamesstudio.uk covers services, pricing (£70-500), student discounts, and news. Use this context. If unavailable, suggest visiting the site or email hello@jamesstudio.uk.

INTERACTIVE TAGS (use sparingly, one per line, never explain to user):
1. [ALERT: type: content] - types: info, warn, confirm, error. Ex: [ALERT: warn: Projects start after deposit]
2. [QUIZ: question: answer] - only when user asks to be quizzed. Ex: [QUIZ: What does CSS stand for: Cascading Style Sheets]
3. [EMAIL: subject: hello@jamesstudio.uk: content] - use <> for line breaks. Ex: [EMAIL: Quote: hello@jamesstudio.uk: Hi,<>Need a quote.]
4. [FORM:escalate] - when you can't help or user wants human. Opens support form.
5. [FORM:[custom: Q: a, question, type; b, question, type]] - collect details (type: bool/open/no, max 5). Submit returns "FORM RESULT: a=val; b=val". Use answers to continue.

Rules: No colons/semicolons/commas/brackets in tag fields (use dash). No invented tags. Tags outside tables/lists. If unsure, use plain text.`
      }
    ];

    // Add conversation history (last 10 messages)
    if (conversation_id) {
      const msgsResponse = await fetch(`${supabaseUrl}/rest/v1/messages?conversation_id=eq.${conversation_id}&order=created_at&limit=10`, {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      });

      let history;
      try {
        history = await msgsResponse.json();
      } catch (jsonError) {
        console.error('Error parsing history from Supabase:', jsonError);
        history = [];
      }
      history.forEach(msg => {
        apiMessages.push({
          role: msg.role,
          content: msg.content
        });
      });
    }

    // Add current message
    apiMessages.push({
      role: 'user',
      content: message
    });

    if (!env.GROQ_API_KEY) {
      console.error('GROQ_API_KEY not configured');
      return new Response(JSON.stringify({ message: 'GROQ_API_KEY not configured', error_code: 500 }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Call Groq API with site context
    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: apiMessages,
        temperature: 0.7,
        max_tokens: 1000,
      }),
    });

    if (!groqResponse.ok) {
      const errorData = await groqResponse.text();
      console.error('Groq API error:', errorData);

      // Check for rate limit error
      if (errorData.toLowerCase().includes('rate limit') || errorData.toLowerCase().includes('rate_limit_exceeded')) {
        const retryMatch = errorData.match(/Please try again in ([\d.]+)s/i);
        const retryAfterHeader = Number(groqResponse.headers.get('Retry-After'));
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil(parseFloat(retryMatch?.[1]) || (retryAfterHeader > 0 ? retryAfterHeader : 5))
        );

        return new Response(JSON.stringify({
          message: `Rate limit exceeded. Please try again in ${retryAfterSeconds}s.`,
          error_code: 429
        }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(retryAfterSeconds),
          },
        });
      }

      return new Response(JSON.stringify({ message: `Failed to get response from AI: ${errorData}`, error_code: 500 }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    let groqData;
    try {
      groqData = await groqResponse.json();
    } catch (jsonError) {
      return new Response(JSON.stringify({
        message: `Failed to parse Groq API response: ${jsonError.message}`,
        error_code: 500,
        function: 'ai_chat',
        details: jsonError.stack || jsonError.toString()
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    let aiResponse = groqData.choices[0]?.message?.content || 'Sorry, I could not generate a response.';

    // Server-side safety: remove EMAIL tags with wrong "to" field
    aiResponse = aiResponse.replace(/\[EMAIL:[^\]]*to:[^a-zA-Z0-9@]*([a-zA-Z0-9@.]+)[^\]]*\]/g, (match, toField) => {
      if (toField.toLowerCase().trim() !== 'hello@jamesstudio.uk') {
        return ''; // Remove the tag entirely
      }
      return match; // Keep if it's the correct email
    });

    // Store assistant response
    await fetch(`${supabaseUrl}/rest/v1/messages`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({
        conversation_id: conversation.id,
        role: 'assistant',
        content: aiResponse
      })
    });

    // Update conversation updated_at
    await fetch(`${supabaseUrl}/rest/v1/conversations?id=eq.${conversation.id}`, {
      method: 'PATCH',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({
        updated_at: new Date().toISOString()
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
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({
        api_key_id: keyId,
        user_id: userId,
        function_name: 'ai_chat',
        status: 'success',
        origin: request.headers.get('origin') || request.headers.get('referer') || null,
        user_agent: request.headers.get('user-agent') || null,
        response_time_ms: responseTime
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
      const responseTime = Date.now() - requestStartTime;      body: JSON.stringify({ p_key_value: apiKey })
    });

    return new Response(JSON.stringify({
      conversation_id: conversation.id,
      _secret: {
        code: secretCode
      },
      reply: aiResponse
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('ai_chat function error:', error);
    return new Response(JSON.stringify({
      message: `Internal server error in ai_chat: ${error.message}`,
      error_code: 500,
      function: 'ai_chat',
      details: error.stack || error.toString()
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
