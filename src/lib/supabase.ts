import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type CrawlJob = {
  id: string;
  user_id: string | null;
  sitemap_filename: string;
  title: string | null;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  total_pages: number;
  pages_crawled: number;
  total_word_count: number;
  created_at: string;
  updated_at: string;
};

export type PageResult = {
  id: string;
  crawl_job_id: string;
  url: string;
  word_count: number;
  language: string | null;
  status: 'success' | 'failed';
  error_message: string | null;
  created_at: string;
};
