const db = require('./db');

const { createApp } = require('../../backend/app');

/* A tiny cookie jar. It keeps the staff and customer cookies apart. */
function makeClient(baseUrl) {
  const cookies = new Map();

  function storeSetCookie(raw) {
    const [pair] = raw.split(';');
    const index = pair.indexOf('=');
    if (index < 0) return;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!value || /expires=thu, 01 jan 1970/i.test(raw)) cookies.delete(name);
    else cookies.set(name, value);
  }

  function cookieHeader() {
    return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  async function request(path, options = {}) {
    const { method = 'GET', body, rawBody, headers = {}, origin = baseUrl } = options;
    const finalHeaders = { origin, ...headers };
    if (rawBody === undefined && !finalHeaders['content-type']) {
      finalHeaders['content-type'] = 'application/json';
    }
    const cookie = cookieHeader();
    if (cookie) finalHeaders.cookie = cookie;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: finalHeaders,
      body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });

    for (const raw of res.headers.getSetCookie()) storeSetCookie(raw);
    const buffer = Buffer.from(await res.arrayBuffer());
    const text = buffer.toString('utf8');
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json, text, buffer, headers: res.headers };
  }

  return {
    request,
    get: (path, options) => request(path, { ...options, method: 'GET' }),
    post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
    put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
    patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
    cookieHeader,
    cookies,
  };
}

async function start() {
  db.ensureSchema();
  await db.reset();

  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function close() {
    await Promise.all(
      Object.values(app.locals.sessionStores || {}).map((store) => store.close())
    );
    await new Promise((resolve) => server.close(resolve));
  }

  return {
    server,
    baseUrl,
    client: () => makeClient(baseUrl),
    close,
  };
}

module.exports = { start, makeClient };
