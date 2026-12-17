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
  const supabaseUrl = env.SUPABASE_URL || import.meta.env.SUPABASE_URL || 'https://pkqkqijmohbvfxxnzhyy.supabase.co';
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || import.meta.env.SUPABASE_SERVICE_ROLE_KEY || 'YOUR_SERVICE_ROLE_KEY';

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

    const body = await request.json();

    // Support both legacy { message } and new { messages: [...] } formats
    let userMessages = [];
    if (body.message) {
      // Legacy format - single message
      userMessages = [{ role: 'user', content: body.message }];
    } else if (body.messages && Array.isArray(body.messages)) {
      // New format - conversation history
      userMessages = body.messages;
    } else {
      return new Response(JSON.stringify({ message: 'Message or messages array is required', error_code: 400 }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Validate messages server-side
    const validMessages = [];
    for (const msg of userMessages.slice(-10)) { // Take last 10 messages
      if (typeof msg !== 'object' || msg === null) continue;
      if (msg.role !== 'user' && msg.role !== 'assistant') continue;
      if (typeof msg.content !== 'string') continue;
      if (msg.content.length > 1000) continue; // Cap at 1000 chars
      validMessages.push({ role: msg.role, content: msg.content });
    }

    if (validMessages.length === 0) {
      return new Response(JSON.stringify({ message: 'No valid messages provided', error_code: 400 }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (!env.GROQ_API_KEY && !import.meta.env.GROQ_API_KEY) {
      console.error('GROQ_API_KEY not configured');
      return new Response(JSON.stringify({ message: 'GROQ_API_KEY not configured. Please add it to Cloudflare Pages Environment Variables.', error_code: 500 }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const groqApiKey = env.GROQ_API_KEY || import.meta.env.GROQ_API_KEY;

    // Build messages array for Groq API
    const apiMessages = [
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
      },
      ...validMessages
    ];

    // Call Groq API with site context
    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${groqApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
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

    const groqData = await groqResponse.json();
    let aiResponse = groqData.choices[0]?.message?.content || 'Sorry, I could not generate a response.';

    // Server-side safety: remove EMAIL tags with wrong "to" field
    aiResponse = aiResponse.replace(/\[EMAIL:[^\]]*to:[^a-zA-Z0-9@]*([a-zA-Z0-9@.]+)[^\]]*\]/g, (match, toField) => {
      if (toField.toLowerCase().trim() !== 'hello@jamesstudio.uk') {
        return ''; // Remove the tag entirely
      }
      return match; // Keep if it's the correct email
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
      message: aiResponse 
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Chat function error:', error);
    return new Response(JSON.stringify({ message: `Internal server error: ${error.message}`, error_code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
