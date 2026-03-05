/*
  # Add Language Detection Support

  1. Schema Changes
    - Add `language` column to `page_results` table
      - Stores detected language code (e.g., 'en', 'es', 'fr')
      - Nullable to support gradual migration
    
  2. Purpose
    - Enable tracking of language for each crawled page
    - Support language consistency analysis across sitemaps
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'page_results' AND column_name = 'language'
  ) THEN
    ALTER TABLE page_results ADD COLUMN language text;
  END IF;
END $$;