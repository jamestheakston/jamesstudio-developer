// get_projects - List all projects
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
  const projects = [
    { id: 1, name: 'E-commerce Platform', status: 'completed', date: '2024-01-15' },
    { id: 2, name: 'Portfolio Website', status: 'in_progress', date: '2024-01-10' },
    { id: 3, name: 'Blog Integration', status: 'completed', date: '2024-01-05' },
  ];

  return new Response(JSON.stringify({
    projects: projects,
    total: projects.length
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
