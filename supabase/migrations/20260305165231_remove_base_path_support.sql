/*
  # Remove Base Path Support

  1. Schema Changes
    - Drop `base_path` column from `crawl_jobs` table
  
  2. Purpose
    - Reverting to accept CSV files with translated URLs instead
*/

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crawl_jobs' AND column_name = 'base_path'
  ) THEN
    ALTER TABLE crawl_jobs DROP COLUMN base_path;
  END IF;
END $$;