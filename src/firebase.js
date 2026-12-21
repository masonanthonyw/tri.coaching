// The app's data lives in a free Firebase Realtime Database (project tri-coach-5bc14, owned by Mason's
// Google account), read and written over its REST API. Its rules open only /tri, to anyone: the owner
// chose that for a personal test app with nothing private in it.
// VITE_DB_URL lets a local test server stand in for the real database during development.
export const DB_URL = import.meta.env?.VITE_DB_URL || 'https://tri-coach-5bc14-default-rtdb.firebaseio.com/tri.json';

// Each table is stored as one JSON string, because Firebase drops empty arrays and nulls from plain JSON.
// shortcut: Firebase caps a string at 10 MB, so ~500 uploaded activities; store activities per row past that.
export const encode = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
export const decode = raw => (raw ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, JSON.parse(v)])) : null);

// Returns { data, sha }; data is null before the first save. sha is Firebase's ETag for the whole tree.
export async function readData() {
  const res = await fetch(DB_URL, { cache: 'no-store', headers: { 'X-Firebase-ETag': 'true' } })
    .catch(() => { throw new Error("Couldn't reach your data. Check your connection and try again."); });
  if (!res.ok) throw new Error(`Couldn't load your data (error ${res.status}). Check your connection.`);
  return { data: decode(await res.json()), sha: res.headers.get('ETag') };
}

// Saves everything (already encoded) only if nobody saved since we read it (sha), and returns the new sha.
export async function writeData(tables, sha) {
  const res = await fetch(DB_URL, {
    method: 'PUT',
    headers: { 'X-Firebase-ETag': 'true', ...(sha && { 'if-match': sha }) },
    body: JSON.stringify(tables),
  }).catch(() => { throw new Error("No connection, so that last change didn't save. Try it again in a moment."); });
  if (res.status === 412) throw new Error('Your data changed on another device. It has been reloaded, so try again.');
  if (!res.ok) throw new Error(`Couldn't save (error ${res.status}). Check your connection and try again.`);
  return res.headers.get('ETag');
}
