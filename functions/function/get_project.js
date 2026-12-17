// get_project - Get a single project by ID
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
  const projects = {
    1: { id: 1, name: 'E-commerce Platform', status: 'completed', date: '2024-01-15', description: 'Full e-commerce solution with payment integration.' },
    2: { id: 2, name: 'Portfolio Website', status: 'in_progress', date: '2024-01-10', description: 'Personal portfolio with project showcase.' },
    3: { id: 3, name: 'Blog Integration', status: 'completed', date: '2024-01-05', description: 'CMS integration for blog content management.' },
  };

  const project = projects[id];

  if (!project) {
    return new Response(JSON.stringify({ message: 'The requested resource does not exist.', error_code: 404 }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  return new Response(JSON.stringify({ project }), {
    headers: { 'Content-Type': 'application/json' }
  });
}
