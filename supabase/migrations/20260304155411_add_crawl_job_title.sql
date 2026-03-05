/*
  # Add Title Column to Crawl Jobs

  1. Changes to Tables
    - Update `crawl_jobs` table:
      - Add `title` text column for custom job names
      - Make it nullable to support existing records
  
  2. Notes
    - Title will be displayed instead of filename when provided
    - Existing jobs will continue using sitemap_filename
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crawl_jobs' AND column_name = 'title'
  ) THEN
    ALTER TABLE crawl_jobs ADD COLUMN title text;
  END IF;
END $$;