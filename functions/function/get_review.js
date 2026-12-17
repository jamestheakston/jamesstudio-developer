// get_review - Get a single review by ID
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
  const { id } = body;

  if (!id) {
    return new Response(JSON.stringify({ message: 'The request body is missing a required parameter: id', error_code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Mock data - replace with actual database query
  const reviews = {
    1: { id: 1, author: 'John Doe', rating: 5, content: 'Excellent work!', date: '2024-01-15' },
    2: { id: 2, author: 'Jane Smith', rating: 4, content: 'Great communication.', date: '2024-01-10' },
    3: { id: 3, author: 'Bob Wilson', rating: 5, content: 'Highly recommended.', date: '2024-01-05' },
  };

  const review = reviews[id];

  if (!review) {
    return new Response(JSON.stringify({ message: 'The requested resource does not exist.', error_code: 404 }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  return new Response(JSON.stringify({ review }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
