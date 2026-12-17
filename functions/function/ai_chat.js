// ai_chat - Send a message to the James Studio AI
export async function onRequestPost(context) {
  const { request } = context;
  const authHeader = request.headers.get('authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const body = await request.json();
  const { message } = body;

  if (!message) {
    return new Response(JSON.stringify({ message: 'The request body is missing a required parameter: message', error_code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Mock AI response - replace with actual AI integration
  const responses = [
    "I'd be happy to help you with that!",
    "That's a great question. Let me look into it.",
    "Thanks for reaching out! Here's what I found...",
    "I understand. Here's my recommendation.",
  ];

  const aiResponse = responses[Math.floor(Math.random() * responses.length)];

  return new Response(JSON.stringify({
    message: aiResponse,
    timestamp: new Date().toISOString()
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
