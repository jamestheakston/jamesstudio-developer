// get_review - Get a single review by ID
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
  const { id } = body;

  if (!id) {
    return new Response(JSON.stringify({ message: 'The request body is missing a required parameter: id', error_code: 400 }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const apiKey = authHeader.replace('Bearer ', '');
  const supabaseUrl = env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;
  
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

    // Fetch reviews from jamesstudio.uk
    let reviews = [];
    try {
      const siteResponse = await fetch('https://jamesstudio.uk');
      const html = await siteResponse.text();

      // Parse testimonials from HTML
      const testimonialMatches = html.match(/Client Testimonial[\s\S]*?Just some of the incredible businesses we've worked with/);
      
      if (testimonialMatches) {
        const testimonialSection = testimonialMatches[0];
        
        // Extract individual testimonials using pattern
        const testimonialBlocks = testimonialSection.match(/>[^<]+<\/blockquote>\s*—\s*([^<]+)/g);
        
        if (testimonialBlocks) {
          testimonialBlocks.forEach((block, index) => {
            const contentMatch = block.match(/>[^<]+<\/blockquote>/);
            const authorMatch = block.match(/—\s*([^<]+)/);
            
            if (contentMatch && authorMatch) {
              const content = contentMatch[0].replace(/^>|<\/blockquote>$/g, '').trim();
              const author = authorMatch[1].trim();
              
              reviews.push({
                id: index + 1,
                author: author,
                rating: 5,
                content: content,
                date: '2026'
              });
            }
          });
        }
      }
    } catch (fetchError) {
      console.error('Error fetching reviews from site:', fetchError);
    }

    const review = reviews.find(r => r.id === parseInt(id));

    if (!review) {
      return new Response(JSON.stringify({ message: 'The requested resource does not exist.', error_code: 404 }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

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
        function_name: 'get_review',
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

    return new Response(JSON.stringify({ review }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ message: 'Something went wrong on our side.', error_code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
