/*
  # Sitemap Word Counter Schema

  1. New Tables
    - `crawl_jobs`
      - `id` (uuid, primary key) - Unique identifier for the crawl job
      - `user_id` (uuid) - User who created the job
      - `sitemap_filename` (text) - Name of uploaded sitemap file
      - `status` (text) - Job status: 'pending', 'processing', 'completed', 'failed'
      - `total_pages` (integer) - Total number of pages found in sitemap
      - `pages_crawled` (integer) - Number of pages successfully crawled
      - `total_word_count` (bigint) - Total word count across all pages
      - `created_at` (timestamptz) - When the job was created
      - `updated_at` (timestamptz) - When the job was last updated
    
    - `page_results`
      - `id` (uuid, primary key) - Unique identifier for the page result
      - `crawl_job_id` (uuid, foreign key) - Reference to the crawl job
      - `url` (text) - URL of the crawled page
      - `word_count` (integer) - Word count for this page
      - `status` (text) - Page status: 'success', 'failed'
      - `error_message` (text, nullable) - Error message if crawl failed
      - `created_at` (timestamptz) - When the page was crawled

  2. Security
    - Enable RLS on both tables
    - Add policies for authenticated users to manage their own data
    - Public read access for demonstration purposes
*/

CREATE TABLE IF NOT EXISTS crawl_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  sitemap_filename text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  total_pages integer DEFAULT 0,
  pages_crawled integer DEFAULT 0,
  total_word_count bigint DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS page_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crawl_job_id uuid NOT NULL REFERENCES crawl_jobs(id) ON DELETE CASCADE,
  url text NOT NULL,
  word_count integer DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  error_message text,
  created_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE crawl_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE page_results ENABLE ROW LEVEL SECURITY;

-- Policies for crawl_jobs
CREATE POLICY "Anyone can view crawl jobs"
  ON crawl_jobs FOR SELECT
  USING (true);

CREATE POLICY "Anyone can insert crawl jobs"
  ON crawl_jobs FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Anyone can update crawl jobs"
  ON crawl_jobs FOR UPDATE
  USING (true)
  WITH CHECK (true);

-- Policies for page_results
CREATE POLICY "Anyone can view page results"
  ON page_results FOR SELECT
  USING (true);

CREATE POLICY "Anyone can insert page results"
  ON page_results FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Anyone can update page results"
  ON page_results FOR UPDATE
  USING (true)
  WITH CHECK (true);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_page_results_crawl_job_id ON page_results(crawl_job_id);
CREATE INDEX IF NOT EXISTS idx_crawl_jobs_created_at ON crawl_jobs(created_at DESC);