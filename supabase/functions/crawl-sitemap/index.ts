import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface SitemapUrl {
  loc: string;
}

// Parse CSV and extract URLs
function parseCSV(csvContent: string): string[] {
  const urls: string[] = [];
  const lines = csvContent.split(/\r?\n/);

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    // Check if line contains commas (CSV format)
    if (trimmedLine.includes(',')) {
      // Split by comma and take first column
      const parts = trimmedLine.split(',');
      const url = parts[0].trim();
      if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
        urls.push(url);
      }
    } else {
      // Treat as single URL per line
      if (trimmedLine.startsWith('http://') || trimmedLine.startsWith('https://')) {
        urls.push(trimmedLine);
      }
    }
  }

  return urls;
}

// Parse sitemap XML and extract URLs
function parseSitemap(xmlContent: string): string[] {
  const urls: string[] = [];

  // Simple regex to extract URLs from sitemap
  const urlPattern = /<loc>(.*?)<\/loc>/g;
  let match;

  while ((match = urlPattern.exec(xmlContent)) !== null) {
    urls.push(match[1]);
  }

  return urls;
}

// Extract text content from HTML and count words
function extractTextAndCount(html: string): number {
  // Remove script and style tags
  let text = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');

  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Decode HTML entities
  text = text.replace(/&nbsp;/g, ' ');
  text = text.replace(/&amp;/g, '&');
  text = text.replace(/&lt;/g, '<');
  text = text.replace(/&gt;/g, '>');
  text = text.replace(/&quot;/g, '"');

  // Split by whitespace and count non-empty words
  const words = text.split(/\s+/).filter(word => word.trim().length > 0);

  return words.length;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const { sitemapContent, filename, title } = await req.json();

    if (!sitemapContent) {
      return new Response(
        JSON.stringify({ error: 'File content is required' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Determine file type and parse accordingly
    const isCSV = filename && filename.endsWith('.csv');
    const urls = isCSV ? parseCSV(sitemapContent) : parseSitemap(sitemapContent);

    if (urls.length === 0) {
      return new Response(
        JSON.stringify({ error: 'No URLs found in sitemap' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    // Create crawl job
    const { data: job, error: jobError } = await supabase
      .from('crawl_jobs')
      .insert({
        sitemap_filename: filename || (isCSV ? 'urls.csv' : 'sitemap.xml'),
        title: title || null,
        status: 'processing',
        total_pages: urls.length,
      })
      .select()
      .maybeSingle();

    if (jobError || !job) {
      throw new Error('Failed to create crawl job');
    }

    // Queue all URLs for background processing
    const queueItems = urls.map(url => ({
      crawl_job_id: job.id,
      url,
      status: 'pending',
    }));

    // Insert URLs in batches to avoid timeout
    const BATCH_SIZE = 100;
    for (let i = 0; i < queueItems.length; i += BATCH_SIZE) {
      const batch = queueItems.slice(i, i + BATCH_SIZE);
      await supabase.from('url_queue').insert(batch);
    }

    // Trigger the first batch processing
    fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/process-crawl-batch`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        'Content-Type': 'application/json',
      },
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        jobId: job.id,
        totalPages: urls.length,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );

  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
