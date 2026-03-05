import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function extractTextAndCount(html: string): number {
  let text = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');

  text = text.replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '');
  text = text.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '');
  text = text.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '');
  text = text.replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/&nbsp;/g, ' ');
  text = text.replace(/&amp;/g, '&');
  text = text.replace(/&lt;/g, '<');
  text = text.replace(/&gt;/g, '>');
  text = text.replace(/&quot;/g, '"');
  const words = text.split(/\s+/).filter(word => word.trim().length > 0);
  return words.length;
}

function detectLanguage(html: string): string {
  const langMatch = html.match(/<html[^>]*\slang=["']([^"']+)["']/i);
  if (langMatch) {
    return langMatch[1].toLowerCase().substring(0, 2);
  }

  let text = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/&nbsp;/g, ' ');
  text = text.toLowerCase();

  const commonWords: Record<string, string[]> = {
    en: ['the', 'and', 'is', 'in', 'to', 'of', 'a', 'for', 'on', 'with'],
    es: ['el', 'la', 'de', 'que', 'y', 'en', 'un', 'ser', 'se', 'por'],
    fr: ['le', 'de', 'un', 'et', 'être', 'à', 'il', 'avoir', 'ne', 'pour'],
    de: ['der', 'die', 'und', 'in', 'den', 'von', 'zu', 'das', 'mit', 'sich'],
    it: ['il', 'di', 'e', 'la', 'per', 'in', 'un', 'che', 'da', 'non'],
    pt: ['o', 'de', 'e', 'a', 'que', 'do', 'em', 'para', 'um', 'com'],
    nl: ['de', 'het', 'een', 'van', 'in', 'en', 'op', 'is', 'voor', 'te'],
    pl: ['i', 'w', 'na', 'z', 'o', 'do', 'się', 'to', 'od', 'po'],
    ru: ['и', 'в', 'не', 'на', 'с', 'что', 'он', 'к', 'это', 'по'],
    ja: ['の', 'に', 'は', 'を', 'た', 'が', 'で', 'て', 'と', 'し'],
    zh: ['的', '一', '是', '不', '了', '在', '人', '有', '我', '他'],
  };

  const scores: Record<string, number> = {};

  for (const [lang, words] of Object.entries(commonWords)) {
    scores[lang] = 0;
    for (const word of words) {
      const regex = new RegExp(`\\b${word}\\b`, 'gi');
      const matches = text.match(regex);
      if (matches) {
        scores[lang] += matches.length;
      }
    }
  }

  let maxScore = 0;
  let detectedLang = 'unknown';

  for (const [lang, score] of Object.entries(scores)) {
    if (score > maxScore) {
      maxScore = score;
      detectedLang = lang;
    }
  }

  return maxScore > 5 ? detectedLang : 'unknown';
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

    const BATCH_SIZE = 10;
    const TIMEOUT_MS = 25000;
    const MAX_RETRIES = 2;

    // Get pending jobs
    const { data: activeJobs } = await supabase
      .from('crawl_jobs')
      .select('id')
      .eq('status', 'processing')
      .limit(5);

    if (!activeJobs || activeJobs.length === 0) {
      return new Response(
        JSON.stringify({ message: 'No active jobs to process' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let totalProcessed = 0;

    for (const job of activeJobs) {
      // Check if job is still processing
      const { data: currentJob } = await supabase
        .from('crawl_jobs')
        .select('status')
        .eq('id', job.id)
        .maybeSingle();

      if (currentJob?.status !== 'processing') {
        continue;
      }

      // Get pending URLs for this job
      const { data: pendingUrls } = await supabase
        .from('url_queue')
        .select('*')
        .eq('crawl_job_id', job.id)
        .eq('status', 'pending')
        .limit(BATCH_SIZE);

      if (!pendingUrls || pendingUrls.length === 0) {
        // Check if all URLs are processed
        const { count: remainingCount } = await supabase
          .from('url_queue')
          .select('*', { count: 'exact', head: true })
          .eq('crawl_job_id', job.id)
          .in('status', ['pending', 'processing']);

        if (remainingCount === 0) {
          await supabase
            .from('crawl_jobs')
            .update({ status: 'completed', updated_at: new Date().toISOString() })
            .eq('id', job.id);
        }
        continue;
      }

      // Process URLs
      for (const queueItem of pendingUrls) {
        // Check if this URL has already been processed
        const { data: existingResult } = await supabase
          .from('page_results')
          .select('id')
          .eq('crawl_job_id', job.id)
          .eq('url', queueItem.url)
          .maybeSingle();

        if (existingResult) {
          // URL already processed, mark queue item as completed
          await supabase
            .from('url_queue')
            .update({
              status: 'completed',
              updated_at: new Date().toISOString()
            })
            .eq('id', queueItem.id);
          totalProcessed++;
          continue;
        }

        // Mark as processing
        await supabase
          .from('url_queue')
          .update({ status: 'processing', updated_at: new Date().toISOString() })
          .eq('id', queueItem.id);

        let success = false;
        let wordCount = 0;
        let language = 'unknown';
        let errorMessage = '';

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

          try {
            const response = await fetch(queueItem.url, {
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SitemapWordCounter/1.0)' },
              signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`);
            }

            const html = await response.text();
            wordCount = extractTextAndCount(html);
            language = detectLanguage(html);
            success = true;
            break;
          } catch (error) {
            clearTimeout(timeoutId);
            errorMessage = error.message;

            if (attempt < MAX_RETRIES) {
              await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
            }
          }
        }

        if (success) {
          await supabase.from('page_results').insert({
            crawl_job_id: job.id,
            url: queueItem.url,
            word_count: wordCount,
            language: language,
            status: 'success',
          });

          await supabase
            .from('url_queue')
            .update({
              status: 'completed',
              updated_at: new Date().toISOString()
            })
            .eq('id', queueItem.id);
        } else {
          await supabase.from('page_results').insert({
            crawl_job_id: job.id,
            url: queueItem.url,
            word_count: 0,
            status: 'failed',
            error_message: errorMessage,
          });

          await supabase
            .from('url_queue')
            .update({
              status: 'failed',
              retry_count: queueItem.retry_count + 1,
              error_message: errorMessage,
              updated_at: new Date().toISOString()
            })
            .eq('id', queueItem.id);
        }

        totalProcessed++;
      }

      // Update job stats
      const { count: crawledCount } = await supabase
        .from('page_results')
        .select('*', { count: 'exact', head: true })
        .eq('crawl_job_id', job.id)
        .eq('status', 'success');

      const { data: wordCountData } = await supabase
        .from('page_results')
        .select('word_count')
        .eq('crawl_job_id', job.id)
        .eq('status', 'success');

      const totalWords = wordCountData?.reduce((sum, row) => sum + (row.word_count || 0), 0) || 0;

      await supabase
        .from('crawl_jobs')
        .update({
          pages_crawled: crawledCount || 0,
          total_word_count: totalWords,
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id);

      // Check again if all URLs are now processed
      const { count: remainingAfterBatch } = await supabase
        .from('url_queue')
        .select('*', { count: 'exact', head: true })
        .eq('crawl_job_id', job.id)
        .in('status', ['pending', 'processing']);

      if (remainingAfterBatch === 0) {
        await supabase
          .from('crawl_jobs')
          .update({ status: 'completed', updated_at: new Date().toISOString() })
          .eq('id', job.id);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        processedUrls: totalProcessed,
        jobsProcessed: activeJobs.length
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    return new Response(
      JSON.stringify({ error: error.message }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
