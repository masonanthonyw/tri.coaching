import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { localClient } from './localdb.js';

// With no Supabase project configured, accounts and data stay on this device.
export const isLocal = !(SUPABASE_URL && SUPABASE_ANON_KEY);
export const supabase = isLocal ? localClient : createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Throw on errors so callers can show them.
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
