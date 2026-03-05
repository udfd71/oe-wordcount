/*
  # Add URL Queue Table for Background Processing

  1. New Tables
    - `url_queue`
      - `id` (uuid, primary key)
      - `crawl_job_id` (uuid, foreign key to crawl_jobs)
      - `url` (text, the URL to crawl)
      - `status` (text, pending/processing/completed/failed)
      - `retry_count` (integer, number of retry attempts)
      - `error_message` (text, error details if failed)
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)
  
  2. Security
    - Enable RLS on `url_queue` table
    - Add policies for service role access
  
  3. Indexes
    - Index on crawl_job_id for efficient queries
    - Index on status for finding pending URLs
*/

CREATE TABLE IF NOT EXISTS url_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  crawl_job_id uuid REFERENCES crawl_jobs(id) ON DELETE CASCADE NOT NULL,
  url text NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  retry_count integer DEFAULT 0 NOT NULL,
  error_message text,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE url_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role has full access to url_queue"
  ON url_queue
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_url_queue_crawl_job_id ON url_queue(crawl_job_id);
CREATE INDEX IF NOT EXISTS idx_url_queue_status ON url_queue(status);
CREATE INDEX IF NOT EXISTS idx_url_queue_job_status ON url_queue(crawl_job_id, status);