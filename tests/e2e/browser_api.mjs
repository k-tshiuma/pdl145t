// API calls for the browser tests' setup, made from a page of the browser rather than from
// Node: Node cannot resolve *.localhost names (local test server), browsers can, and the
// page trusts what the browser trusts.
//   const api = await apiClient(browser, 'https://admin.bcs.localhost:9443');
//   const token = (await api('/api/auth/login', { username, password })).data.accessToken;
export async function apiClient(browser, origin) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${origin}/`);  // any answer will do: it only gives the page this origin
  return (path, body, token) => page.evaluate(async ([path, body, token]) => {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }, [path, body, token]);
}
