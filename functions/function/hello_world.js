// hello_world - Check that your API key is configured correctly
export async function onRequestPost(context) {
  const { request } = context;
  const authHeader = request.headers.get('authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  return new Response(JSON.stringify({
    message: 'Hello! Your API key is configured correctly.',
    status: 'success'
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
