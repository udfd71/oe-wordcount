/*
  # Add Base Path Support for URL Customization

  1. Schema Changes
    - Add `base_path` column to `crawl_jobs` table
      - Stores custom base path like '/es/' or 'https://example.com/fr/'
      - Nullable to maintain backward compatibility
      - Prepended to all URLs from the sitemap
  
  2. Purpose
    - Enable crawling different language versions by modifying URL paths
    - Support both relative paths (/es/) and full base URLs
    - Allow users to crawl localized versions of their sitemaps
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crawl_jobs' AND column_name = 'base_path'
  ) THEN
    ALTER TABLE crawl_jobs ADD COLUMN base_path text;
  END IF;
END $$;