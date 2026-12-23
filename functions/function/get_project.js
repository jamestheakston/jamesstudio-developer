import { checkFunctionScope, enforceRateLimit } from '../_shared/api.js';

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

  const apiKey = authHeader.replace('Bearer ', '');
  const requestStartTime = Date.now();
  const supabaseUrl = env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    let body;
    try {
      body = await request.json();
    } catch (jsonError) {
      return new Response(JSON.stringify({
        message: 'Invalid JSON in request body',
        error_code: 400,
        function: 'get_project',
        details: jsonError.message
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const { id } = body;

    if (!id) {
      return new Response(JSON.stringify({
        message: 'The request body is missing a required parameter: id',
        error_code: 400,
        function: 'get_project'
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Validate API key
    const validateResponse = await fetch(`${supabaseUrl}/rest/v1/api_keys?key_value=eq.${apiKey}&is_active=eq.true&select=id,user_id,restriction_mode,allowed_origins,allowed_functions`, {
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
    const userId = keys[0].user_id;
    const restrictionMode = keys[0].restriction_mode || 'unrestricted';
    const allowedOrigins = keys[0].allowed_origins || [];

    // Function scope + per-user rate limit
    const scopeError = checkFunctionScope(keys[0], 'get_project');
    if (scopeError) return scopeError;
    const rateError = await enforceRateLimit(env, userId);
    if (rateError) return rateError;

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

    // Check monthly usage limit based on plan (10k free, 50k pro)
    const usageCheckResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/check_usage_limit`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_user_id: userId })
    });

    let monthlyUsage = 0;
    let usageLimit = 10000;
    let limitExceeded = false;

    if (usageCheckResponse.ok) {
      try {
        const usageData = await usageCheckResponse.json();
        // Supabase RPC returns as array or single value
        const data = Array.isArray(usageData) ? usageData[0] : usageData;
        if (data) {
          monthlyUsage = data.count || 0;
          usageLimit = data.usage_limit || 10000;
          limitExceeded = data.exceeded || false;
        }
      } catch (e) {
        console.error('Error parsing usage check response:', e);
      }
    }

    // Check if user has auto-block enabled (block at limit instead of allowing layover)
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

    // Only enforce limit if auto-block is enabled
    if (autoBlockAtLimit && limitExceeded) {
      return new Response(JSON.stringify({
        message: `Monthly usage limit exceeded. You have reached the ${usageLimit.toLocaleString()} request limit for this month.`,
        error_code: 429
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Fetch projects from jamesstudio.uk
    let projects = [];
    try {
      const siteResponse = await fetch('https://jamesstudio.uk');
      const html = await siteResponse.text();

      // Parse projects from HTML - look for project cards
      const projectBlocks = html.match(/<!-- Project \d+ -->[\s\S]*?<\/a>/g);
      
      if (projectBlocks) {
        projectBlocks.forEach((block, index) => {
          const nameMatch = block.match(/<h3[^>]*>([^<]+)<\/h3>/);
          const typeMatch = block.match(/<span[^>]*text-xs uppercase font-semibold[^>]*>([^<]+)<\/span>/);
          const yearMatch = block.match(/<span[^>]*>\s*(\d{4})\s*<\/span>/);
          const linkMatch = block.match(/href="([^"]+)"/);
          
          if (nameMatch) {
            const name = nameMatch[1].trim();
            const type = typeMatch ? typeMatch[1].trim() : 'Website';
            const year = yearMatch ? yearMatch[1] : '2026';
            const link = linkMatch ? linkMatch[1] : '';
            
            projects.push({
              id: index + 1,
              name: name,
              type: type,
              year: year,
              link: `https://jamesstudio.uk${link}`,
              status: 'completed'
            });
          }
        });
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
    const responseTime = Date.now() - requestStartTime;
    await fetch(`${supabaseUrl}/rest/v1/api_usage`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        api_key_id: keyId,
        user_id: userId,
        function_name: 'get_project',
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
      body: JSON.stringify({ p_key_value: apiKey })
    });

    return new Response(JSON.stringify({ project }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('get_project function error:', error);
    return new Response(JSON.stringify({
      message: `Internal server error in get_project: ${error.message}`,
      error_code: 500,
      function: 'get_project',
      details: error.stack || error.toString()
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
