/**
 * Same-origin Vercel API bridge.
 * This only forwards requests. The original Express backend remains untouched.
 * Set BACKEND_URL to the deployed backend origin, for example:
 * https://cashora-api.onrender.com
 */
export const config = { maxDuration: 30 };

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(value));
}

export default async function handler(req, res) {
  const backendUrl = process.env.BACKEND_URL;
  if (!backendUrl) {
    return sendJson(res, 500, {
      message: 'BACKEND_URL is not configured. Add your deployed backend origin in Vercel Environment Variables.'
    });
  }

  try {
    const requestUrl = new URL(req.url || '/', `https://${req.headers?.host || 'localhost'}`);
    const routedPath = req.query?.path ?? requestUrl.searchParams.get('path');
    const path = Array.isArray(routedPath) ? routedPath.join('/') : String(routedPath || '');
    const safePath = path.replace(/^\/+/, '');

    // The only accepted destinations are relative paths under this backend's /api namespace.
    if (!safePath || safePath.split('/').some((segment) => segment === '..') || !/^[a-zA-Z0-9/_-]+$/.test(safePath)) {
      return sendJson(res, 400, { message: 'Invalid API route.' });
    }

    const backendOrigin = new URL(backendUrl);
    if (!['http:', 'https:'].includes(backendOrigin.protocol)) {
      return sendJson(res, 500, { message: 'BACKEND_URL must use HTTPS (or HTTP for local testing).' });
    }

    const target = new URL(`/api/${safePath}`, backendOrigin.origin);
    // Preserve real request query parameters, excluding the internal rewrite parameter.
    for (const [key, value] of requestUrl.searchParams.entries()) {
      if (key !== 'path') target.searchParams.append(key, value);
    }

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers || {})) {
      const lower = name.toLowerCase();
      if (['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding', 'keep-alive', 'upgrade', 'expect', 'te', 'trailer'].includes(lower) || value == null) continue;
      headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
    }

    let body;
    const method = String(req.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD'].includes(method) && req.body != null) {
      body = typeof req.body === 'string' || Buffer.isBuffer(req.body)
        ? req.body
        : JSON.stringify(req.body);
    }

    const upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: 'manual'
    });

    // Fetch transparently decompresses the body; do not forward stale encoding/length headers.
    for (const [name, value] of upstream.headers.entries()) {
      if (['connection', 'content-encoding', 'content-length', 'transfer-encoding', 'set-cookie'].includes(name.toLowerCase())) continue;
      res.setHeader(name, value);
    }
    res.setHeader('cache-control', 'no-store');

    const cookies = typeof upstream.headers.getSetCookie === 'function'
      ? upstream.headers.getSetCookie()
      : (upstream.headers.get('set-cookie') ? [upstream.headers.get('set-cookie')] : []);
    if (cookies.length) res.setHeader('set-cookie', cookies);

    const payload = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = upstream.status;
    return res.end(payload);
  } catch (error) {
    console.error('[Cashora API bridge]', error);
    return sendJson(res, 502, {
      message: 'The Cashora API could not be reached. Check that the backend is online and BACKEND_URL is correct.'
    });
  }
}
