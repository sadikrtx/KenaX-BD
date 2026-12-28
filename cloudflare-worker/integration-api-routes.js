// Integration API proxy (TEST only).
//
// The integration API itself lives in functions/index.js as the Firebase
// function `museIntegrationApi` (auth: X-API-Key checked against the
// integration_secrets/muse_connector hash in Firestore). It was never part
// of this Worker, so /api/integration/* fell through to the 404 handler.
// This module restores those routes on the Worker by proxying TEST paths
// to the TEST project's function. Production paths are intentionally NOT
// proxied yet (TEST-only instruction) and return an honest 503.
//
// Contract:
//   /api/integration/*            -> TEST (legacy unprefixed)
//   /test/api/integration/*       -> TEST
//   /production/api/integration/* -> 503 not configured

const TEST_INTEGRATION_UPSTREAM =
  'https://asia-southeast1-gen-lang-client-0077501500.cloudfunctions.net/museIntegrationApi';

function jsonResponse(request, status, payload) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  const origin = request.headers.get('Origin');
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

export async function handleIntegrationApiRequest(request, env = {}) {
  const url = new URL(request.url);
  const pathname = url.pathname;

  let upstreamPath = null;
  if (pathname.startsWith('/api/integration/') || pathname === '/api/integration') {
    upstreamPath = pathname;
  } else if (pathname.startsWith('/test/api/integration/') || pathname === '/test/api/integration') {
    upstreamPath = pathname.slice('/test'.length);
  } else if (
    pathname.startsWith('/production/api/integration/') ||
    pathname === '/production/api/integration'
  ) {
    return jsonResponse(request, 503, {
      ok: false,
      error: 'integration_api_production_not_configured',
      message: 'Production integration API is not configured on this Worker yet.',
    });
  } else {
    return null;
  }

  const upstreamBase = env.INTEGRATION_API_TEST_UPSTREAM || TEST_INTEGRATION_UPSTREAM;
  const upstreamUrl = upstreamBase.replace(/\/+$/, '') + upstreamPath + url.search;

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('cf-connecting-ip');
  headers.delete('cf-ipcountry');
  headers.delete('cf-ray');
  headers.delete('cf-visitor');
  headers.delete('x-forwarded-for');
  headers.delete('x-forwarded-proto');
  headers.delete('x-forwarded-host');

  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, init);
  } catch (err) {
    return jsonResponse(request, 502, {
      ok: false,
      error: 'integration_upstream_unreachable',
      message: (err && err.message) || 'Integration upstream unreachable.',
    });
  }

  // A Google HTML 404 means the function is not deployed; report that
  // honestly as 503 instead of a misleading route 404.
  const contentType = upstream.headers.get('Content-Type') || '';
  if (upstream.status === 404 && !contentType.includes('application/json')) {
    return jsonResponse(request, 503, {
      ok: false,
      error: 'integration_upstream_not_deployed',
      message: 'TEST integration function (museIntegrationApi) is not deployed yet.',
    });
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');
  responseHeaders.delete('transfer-encoding');
  const origin = request.headers.get('Origin');
  if (origin && !responseHeaders.has('Access-Control-Allow-Origin')) {
    responseHeaders.set('Access-Control-Allow-Origin', origin);
    responseHeaders.set('Vary', 'Origin');
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
