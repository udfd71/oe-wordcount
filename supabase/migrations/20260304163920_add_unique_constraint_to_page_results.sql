/*
  # Add unique constraint to page_results

  1. Changes
    - Remove duplicate entries from page_results table (keeping the first occurrence)
    - Add unique constraint on (crawl_job_id, url) to prevent future duplicates
    - This ensures each URL is only counted once per crawl job
  
  2. Security
    - No changes to RLS policies
*/

-- Remove duplicates, keeping only the first entry for each URL per job
DELETE FROM page_results a
USING page_results b
WHERE a.id > b.id 
  AND a.crawl_job_id = b.crawl_job_id 
  AND a.url = b.url;

-- Add unique constraint to prevent future duplicates
ALTER TABLE page_results
ADD CONSTRAINT page_results_crawl_job_url_unique 
UNIQUE (crawl_job_id, url);