/**
 * PairDocs — Supabase Client Initialization
 *
 * Replace SUPABASE_URL and SUPABASE_KEY with your Supabase project's
 * URL and Publishable (anon) Key from Project Settings -> API.
 */
const SUPABASE_URL = 'https://ifrmfqfsluqfqnfjijzf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XOubLuwJF4RY71NVxy-R_A_SSdsJRse';

if (window.supabase && typeof window.supabase.createClient === 'function') {
  window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} else {
  console.error(
    'PairDocs: Supabase JS SDK not found. Ensure @supabase/supabase-js@2 is loaded before js/supabase-client.js.'
  );
}
