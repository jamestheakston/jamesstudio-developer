// get_reviews - List all reviews
export async function onRequestPost(context) {
  const { request } = context;
  const authHeader = request.headers.get('authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ message: 'The API key is missing or invalid.', error_code: 401 }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Mock data - replace with actual database query
  const reviews = [
    { id: 1, author: 'John Doe', rating: 5, content: 'Excellent work!', date: '2024-01-15' },
    { id: 2, author: 'Jane Smith', rating: 4, content: 'Great communication.', date: '2024-01-10' },
    { id: 3, author: 'Bob Wilson', rating: 5, content: 'Highly recommended.', date: '2024-01-05' },
  ];

  return new Response(JSON.stringify({
    reviews: reviews,
    total: reviews.length
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
