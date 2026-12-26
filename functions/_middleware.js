const SECURITY_ALERT_ENABLED = true;

const API_FUNCTIONS = new Set([
  'hello_world', 'get_reviews', 'get_review', 'get_projects', 'get_project', 'submit_form', 'ai_chat'
]);

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function securityAlertResponse(request) {
  const rayId =
    request.headers.get('cf-ray') ||
    crypto.randomUUID().replace(/-/g, '').slice(0, 16);

  const accept = request.headers.get('Accept') || '';
  if (!accept.includes('text/html')) {
    return new Response(
      JSON.stringify({
        error: 'service_unavailable',
        message: 'Automated security alert: API and dashboard are unavailable.',
        status: 503,
        ray_id: rayId
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Retry-After': '300'
        }
      }
    );
  }

  const html = `<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" type="image/svg+xml" href="favicon.svg"><title>503 — James Studio Developer</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap"><script src="https://unpkg.com/lucide@latest"></script><style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);--bg:#ffffff;--bg-soft:#f7f9f7;--fg:#0b0f0c;--muted:#5a625c;--faint:#9aa29c;--line:#e6eae7;--accent:#16b364;--accent-ink:#0b7a42;--accent-tint:#e9f7ef;--card:#ffffff;--btn-bg:#0b0f0c;--btn-fg:#ffffff;--warn:#c2410c;--warn-tint:rgba(194,65,12,.09);--warn-line:rgba(194,65,12,.25);--shadow:0 30px 80px -30px rgba(10,60,30,.28),0 2px 6px rgba(10,30,15,.05);--serif:"Newsreader","Iowan Old Style",Georgia,serif;--sans:"Inter",system-ui,-apple-system,"Segoe UI",sans-serif;--mono:"JetBrains Mono",ui-monospace,Menlo,monospace}html{scroll-padding-top:env(safe-area-inset-top,0px)}@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#090c0a;--bg-soft:#0e130f;--fg:#f1f5f2;--muted:#a2aca4;--faint:#6c756e;--line:#1f2822;--accent:#2fd57e;--accent-ink:#5be39a;--accent-tint:#112a1c;--card:#0f1511;--btn-bg:#f1f5f2;--btn-fg:#0b0f0c;--warn:#fb923c;--warn-tint:rgba(251,146,60,.12);--warn-line:rgba(251,146,60,.3);--shadow:0 30px 80px -30px rgba(0,0,0,.8),0 2px 6px rgba(0,0,0,.4);color-scheme:dark}}:root[data-theme="dark"]{--bg:#090c0a;--bg-soft:#0e130f;--fg:#f1f5f2;--muted:#a2aca4;--faint:#6c756e;--line:#1f2822;--accent:#2fd57e;--accent-ink:#5be39a;--accent-tint:#112a1c;--card:#0f1511;--btn-bg:#f1f5f2;--btn-fg:#0b0f0c;--warn:#fb923c;--warn-tint:rgba(251,146,60,.12);--warn-line:rgba(251,146,60,.3);--shadow:0 30px 80px -30px rgba(0,0,0,.8),0 2px 6px rgba(0,0,0,.4);color-scheme:dark}*{box-sizing:border-box}body{margin:0;padding:0 16px;font:15px/1.55 var(--sans);background:var(--bg);color:var(--fg);padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));overflow-x:hidden;min-height:100dvh;display:flex;flex-direction:column}a{color:inherit;text-decoration:none}:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:6px}.wrap{width:100%;max-width:1200px;margin:0 auto;flex:1;display:flex;flex-direction:column}.nav{display:flex;align-items:center;justify-content:space-between;height:68px}.brand{display:flex;align-items:center;gap:9px;font-weight:600;letter-spacing:-0.01em}.brand small{font-weight:500;color:var(--muted);border:1px solid var(--line);border-radius:6px;padding:1px 7px;font-size:11.5px}.brand-mark{width:22px;height:22px;border-radius:7px;background:linear-gradient(135deg,var(--accent),#b4ee6a);display:grid;place-items:center;color:#04210f;font:600 12px var(--serif)}.icon-btn{width:36px;height:36px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--fg);display:grid;place-items:center;cursor:pointer}.btn{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 18px;border-radius:10px;font-weight:500;font-size:14.5px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer;font-family:inherit}.btn:hover{border-color:var(--faint)}.btn-dark{background:var(--btn-bg);color:var(--btn-fg);border-color:var(--btn-bg)}.alert-wrap{position:relative;flex:1;display:grid;place-items:center;padding:32px 0}.glow{position:absolute;left:50%;top:0;width:100vw;height:100%;transform:translateX(-50%);overflow:hidden;pointer-events:none}.glow::before{content:"";position:absolute;right:-10%;top:20%;width:70%;height:90%;background:radial-gradient(closest-side,color-mix(in srgb,var(--warn) 14%,transparent),transparent)}.card{position:relative;z-index:2;width:100%;max-width:680px;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);padding:36px}.pill{display:inline-flex;align-items:center;gap:8px;padding:5px 10px;border:1px solid var(--warn-line);border-radius:8px;background:var(--warn-tint);color:var(--warn);font-size:12.5px;font-weight:500}.pill .dot{width:7px;height:7px;border-radius:50%;background:var(--warn)}.pill .num{font-family:var(--mono);background:var(--bg-soft);border:1px solid var(--line);color:var(--fg);padding:2px 7px;border-radius:5px;font-size:12px}h1{font-family:var(--serif);font-weight:400;letter-spacing:-0.02em;font-size:clamp(36px,5vw,52px);line-height:1.06;margin:18px 0 14px}.sub{color:var(--muted);font-size:16px;margin:0 0 24px;max-width:560px}.notice{padding:14px 16px;border-radius:12px;border:1px solid var(--line);background:var(--bg-soft);font-size:13.5px;color:var(--fg);margin-bottom:24px}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:26px}.meta{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--bg-soft)}.meta small{display:block;font:500 10.5px var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--faint);margin-bottom:4px}.meta code{font:400 12.5px var(--mono);color:var(--fg);word-break:break-all}.cta{display:flex;gap:10px;flex-wrap:wrap}footer{display:flex;justify-content:space-between;flex-wrap:wrap;gap:14px;padding:28px 0 36px;color:var(--faint);font-size:13px}#pattern-canvas{position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none}@media (max-width:720px){.grid{grid-template-columns:1fr}.card{padding:24px}}@media (prefers-reduced-motion: reduce){#pattern-canvas{display:none}}</style></head><body><div class="wrap"><header class="nav"><a class="brand" href="/"><span class="brand-mark">J</span>James Studio <small>Developers</small></a><button class="icon-btn" id="theme" aria-label="Toggle light and dark theme"><i data-lucide="sun" style="width:16px;height:16px;"></i></button></header><main class="alert-wrap"><div class="glow" aria-hidden="true"></div><section class="card" role="alert" aria-live="assertive"><div class="pill"><span class="dot"></span>Automated security alert <span class="num">503</span></div><h1>API and dashboard unavailable.</h1><p class="sub">An automated security alert triggered protective containment. Access to the James Studio API endpoints and developer dashboard is temporarily unavailable.</p><div class="notice">Requests are paused while automated checks verify endpoint integrity. No changes are required on your side.</div><div class="grid"><div class="meta"><small>Status</small><code>503 Unavailable</code></div><div class="meta"><small>Scope</small><code>API &amp; Dashboard</code></div><div class="meta"><small>Ray ID</small><code>${escapeHtml(rayId)}</code></div></div><div class="cta"><button class="btn btn-dark" type="button" onclick="location.reload()">Retry check</button><a class="btn" href="https://docs.jamesstudio.uk">View docs</a></div></section></main><footer><span>© 2026 James Studio</span><span>Protective containment active</span></footer></div><canvas id="pattern-canvas"></canvas><script>const themeBtn=document.getElementById('theme');let isDark=window.matchMedia('(prefers-color-scheme: dark)').matches;themeBtn.addEventListener('click',()=>{isDark=!isDark;document.documentElement.setAttribute('data-theme',isDark?'dark':'light');});const canvas=document.getElementById('pattern-canvas'),ctx=canvas.getContext('2d');let width,height,lines=[],time=0;function resize(){width=canvas.width=window.innerWidth;height=canvas.height=window.innerHeight;lines=[];for(let i=0;i<60;i++)lines.push({offset:i*.02,amplitude:40+Math.random()*60,frequency:.002+Math.random()*.001,phase:Math.random()*Math.PI*2})}function getGradientColor(t){return\`rgb(\${Math.round(22+141*t)}, \${Math.round(179+51*t)}, \${Math.round(100-47*t)})\`}function drawPattern(){ctx.clearRect(0,0,width,height);const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;if(!reduced)time+=.016;lines.forEach((line,i)=>{ctx.beginPath();const progress=i/lines.length;for(let x=0;x<=width;x+=5){const t=x/width,baseY=height*.8+(height*.2-height*.8)*t,y=reduced?baseY:baseY+Math.sin(x*line.frequency+time+line.phase)*line.amplitude*(1-t*.5)+Math.sin(t*Math.PI*2+time*.3+line.offset)*20;if(x===0)ctx.moveTo(x,y);else ctx.lineTo(x,y)}ctx.strokeStyle=getGradientColor(progress);ctx.globalAlpha=Math.sin(progress*Math.PI)*.15;ctx.lineWidth=1;ctx.stroke()});requestAnimationFrame(drawPattern)}window.addEventListener('resize',resize);resize();drawPattern();document.addEventListener('DOMContentLoaded',()=>{if(window.lucide)lucide.createIcons();});</script></body></html>`;

  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Retry-After': '300'
    }
  });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (SECURITY_ALERT_ENABLED && url.pathname !== '/health') {
    return securityAlertResponse(context.request);
  }

  const start = Date.now();
  const response = await context.next();

  try {
    const fn = url.pathname.split('/').filter(Boolean).pop();
    if (response.status < 400 || !API_FUNCTIONS.has(fn)) return response;

    const auth = context.request.headers.get('authorization') || '';
    if (!auth.startsWith('Bearer ')) return response;
    const apiKey = auth.slice(7);

    const key = context.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = { apikey: key, Authorization: `Bearer ${key}` };

    const keyRes = await fetch(
      `${context.env.SUPABASE_URL}/rest/v1/api_keys?key_value=eq.${encodeURIComponent(apiKey)}&select=id,user_id&limit=1`,
      { headers }
    );
    if (!keyRes.ok) return response;
    const rows = await keyRes.json();
    if (!rows.length) return response;

    let errorMessage = null;
    try {
      const body = await response.clone().text();
      try {
        const parsed = JSON.parse(body);
        errorMessage = parsed?.message || parsed?.error || null;
      } catch {
        errorMessage = body.slice(0, 500) || null;
      }
    } catch {}

    await fetch(`${context.env.SUPABASE_URL}/rest/v1/api_usage`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key_id: rows[0].id,
        user_id: rows[0].user_id,
        function_name: fn,
        status: 'error',
        error_code: response.status,
        error_message: errorMessage ? String(errorMessage).slice(0, 1000) : null,
        origin: context.request.headers.get('origin') || context.request.headers.get('referer') || null,
        user_agent: context.request.headers.get('user-agent') || null,
        response_time_ms: Date.now() - start
      })
    });
  } catch (e) {
    console.error('failure logging error:', e);
  }

  return response;
}