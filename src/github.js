// The app's data lives in data/db.json in the GitHub repo. Each device reads and writes it
// with a fine-grained token the owner pastes once; the token stays in that browser only.
export const REPO = 'masonanthonyw/tri.coaching';
export const PATH = 'data/db.json';
export const FILE_URL = `https://github.com/${REPO}/blob/main/${PATH}`;
export const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=Tri%20Coach%20data'
  + '&description=Lets%20the%20Tri%20Coach%20app%20save%20data%2Fdb.json&target_name=masonanthonyw&contents=write';
const API = `https://api.github.com/repos/${REPO}`;
const TOKEN_KEY = 'gh-token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = t => (t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY));

const MESSAGES = {
  401: 'GitHub says this token is wrong or expired. Paste a new one.',
  403: "This token can't change tri.coaching. Give it Contents: Read and write on that repo.",
  409: 'Your data changed on another device. It has been reloaded, so try again.',
  422: 'Your data changed on another device. It has been reloaded, so try again.',
};

async function gh(path, opts = {}) {
  const res = await fetch(API + path, {
    cache: 'no-store', ...opts,
    headers: { Authorization: `Bearer ${getToken()}`, Accept: 'application/vnd.github+json', ...opts.headers },
  });
  if (res.ok || res.status === 404) return res;
  const err = new Error(MESSAGES[res.status] || `GitHub error ${res.status}`);
  err.status = res.status;
  throw err;
}

export function toB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const fromB64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

// Returns { data, sha }; data is null before the first save.
export async function readData() {
  const res = await gh(`/contents/${PATH}`);
  if (res.status === 404) return { data: null, sha: null };
  const meta = await res.json();
  // The contents API leaves out files over 1 MB; the blob API returns them.
  const b64 = meta.content || (await (await gh(`/git/blobs/${meta.sha}`)).json()).content;
  return { data: JSON.parse(fromB64(b64)), sha: meta.sha };
}

// Saves the whole file as one commit and returns the new sha. A stale sha is refused by GitHub (409).
export async function writeData(data, sha) {
  const res = await gh(`/contents/${PATH}`, {
    method: 'PUT',
    body: JSON.stringify({ message: 'Update app data', content: toB64(JSON.stringify(data)), ...(sha && { sha }) }),
  });
  if (res.status === 404) throw new Error(MESSAGES[403]);
  return (await res.json()).content.sha;
}
