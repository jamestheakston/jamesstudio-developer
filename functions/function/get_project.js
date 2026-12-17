// get_project - Get a single project by ID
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

    // Fetch projects from jamesstudio.uk
    let projects = [];
    try {
      const siteResponse = await fetch('https://jamesstudio.uk');
      const html = await siteResponse.text();

      // Parse projects from HTML - look for the Portfolio section
      const portfolioMatches = html.match(/02 \/ Portfolio[\s\S]*?Just some of the incredible businesses we've worked with/);
      
      if (portfolioMatches) {
        const portfolioSection = portfolioMatches[0];
        
        // Extract project cards using pattern
        const projectBlocks = portfolioSection.match(/\[([^\]]+)\][\s\S]*?### ([^\n]+)[\s\S]*?(\d{4})/g);
        
        if (projectBlocks) {
          projectBlocks.forEach((block, index) => {
            const nameMatch = block.match(/### ([^\n]+)/);
            const yearMatch = block.match(/(\d{4})/);
            const typeMatch = block.match(/\[([^\]]+)\]/);
            
            if (nameMatch && yearMatch) {
              const name = nameMatch[1].trim();
              const year = yearMatch[1];
              const type = typeMatch ? typeMatch[1].trim() : 'Website';
              
              projects.push({
                id: index + 1,
                name: name,
                type: type,
                year: year,
                status: 'completed'
              });
            }
          });
        }
      }
    } catch (fetchError) {
      console.error('Error fetching projects from site:', fetchError);
    }

    const project = projects.find(p => p.id === parseInt(id));

    if (!project) {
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
        function_name: 'get_project',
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

    return new Response(JSON.stringify({ project }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ message: 'Something went wrong on our side.', error_code: 500 }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
