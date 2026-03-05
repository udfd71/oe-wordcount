/*
  # Add Pause, Cancel, and Delete Support to Crawl Jobs

  1. Changes to Tables
    - Update `crawl_jobs` table:
      - Modify status enum to include 'paused' and 'cancelled' states
      - Add `paused_at` timestamp column
      - Add `cancelled_at` timestamp column
    
  2. Security
    - No RLS changes needed (existing policies remain)
  
  3. Notes
    - Status can now be: 'pending', 'processing', 'paused', 'cancelled', 'completed', 'failed'
    - Paused jobs can be resumed
    - Cancelled jobs cannot be resumed
    - All related page_results will cascade delete when a job is deleted
*/

-- First, update the check constraint to allow new statuses
ALTER TABLE crawl_jobs 
DROP CONSTRAINT IF EXISTS crawl_jobs_status_check;

ALTER TABLE crawl_jobs 
ADD CONSTRAINT crawl_jobs_status_check 
CHECK (status IN ('pending', 'processing', 'paused', 'cancelled', 'completed', 'failed'));

-- Add new timestamp columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crawl_jobs' AND column_name = 'paused_at'
  ) THEN
    ALTER TABLE crawl_jobs ADD COLUMN paused_at timestamptz;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'crawl_jobs' AND column_name = 'cancelled_at'
  ) THEN
    ALTER TABLE crawl_jobs ADD COLUMN cancelled_at timestamptz;
  END IF;
END $$;