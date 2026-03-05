import { useState, useEffect } from 'react';
import { Upload, FileText, Loader2, CheckCircle, XCircle, ExternalLink, RefreshCw, Pause, Play, Ban, Trash2 } from 'lucide-react';
import { supabase, CrawlJob, PageResult } from './lib/supabase';

function App() {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [currentJob, setCurrentJob] = useState<CrawlJob | null>(null);
  const [pageResults, setPageResults] = useState<PageResult[]>([]);
  const [error, setError] = useState<string>('');
  const [pastJobs, setPastJobs] = useState<CrawlJob[]>([]);

  useEffect(() => {
    const loadPastJobs = async () => {
      const { data } = await supabase
        .from('crawl_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10);

      if (data) {
        setPastJobs(data);
      }
    };

    loadPastJobs();
  }, []);

  useEffect(() => {
    if (!currentJob) return;

    const loadPageResults = async () => {
      const { data } = await supabase
        .from('page_results')
        .select('*')
        .eq('crawl_job_id', currentJob.id)
        .order('created_at', { ascending: true });

      if (data) {
        setPageResults(data);
      }
    };

    loadPageResults();

    const channelName = `crawl-updates-${currentJob.id}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'crawl_jobs',
          filter: `id=eq.${currentJob.id}`,
        },
        (payload) => {
          const updatedJob = payload.new as CrawlJob;
          setCurrentJob(updatedJob);
          setPastJobs((prev) =>
            prev.map((j) => (j.id === updatedJob.id ? updatedJob : j))
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'page_results',
          filter: `crawl_job_id=eq.${currentJob.id}`,
        },
        (payload) => {
          setPageResults((prev) => [...prev, payload.new as PageResult]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentJob?.id]);

  useEffect(() => {
    if (!currentJob || currentJob.status !== 'processing') return;

    let stallCounter = 0;
    let isActive = true;

    const autoProcessInterval = setInterval(async () => {
      if (!isActive) return;

      const { data: job } = await supabase
        .from('crawl_jobs')
        .select('*')
        .eq('id', currentJob.id)
        .maybeSingle();

      if (!job || job.status !== 'processing') {
        clearInterval(autoProcessInterval);
        return;
      }

      stallCounter++;
      if (stallCounter >= 2) {
        await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/process-crawl-batch`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            },
          }
        );
        stallCounter = 0;
      }
    }, 5000);

    return () => {
      isActive = false;
      clearInterval(autoProcessInterval);
    };
  }, [currentJob?.id, currentJob?.status]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && (selectedFile.name.endsWith('.xml') || selectedFile.name.endsWith('.csv'))) {
      setFile(selectedFile);
      setError('');
    } else {
      setError('Please select a valid XML or CSV file');
      setFile(null);
    }
  };

  const handleUpload = async () => {
    if (!file) return;

    setUploading(true);
    setError('');
    setPageResults([]);

    try {
      const fileContent = await file.text();

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/crawl-sitemap`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            sitemapContent: fileContent,
            filename: file.name,
            title: title.trim() || null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to start crawl');
      }

      const { data: job } = await supabase
        .from('crawl_jobs')
        .select('*')
        .eq('id', data.jobId)
        .maybeSingle();

      if (job) {
        setCurrentJob(job);
        setPastJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      }

      setTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setUploading(false);
    }
  };

  const loadJob = async (jobId: string) => {
    setPageResults([]);

    const { data: job } = await supabase
      .from('crawl_jobs')
      .select('*')
      .eq('id', jobId)
      .maybeSingle();

    if (job) {
      setCurrentJob(job);
      setError('');
    }
  };

  const refreshCurrentJob = async () => {
    if (!currentJob) return;

    const { data: job } = await supabase
      .from('crawl_jobs')
      .select('*')
      .eq('id', currentJob.id)
      .maybeSingle();

    if (job) {
      setCurrentJob(job);
    }

    const { data: results } = await supabase
      .from('page_results')
      .select('*')
      .eq('crawl_job_id', currentJob.id)
      .order('created_at', { ascending: true });

    if (results) {
      setPageResults(results);
    }
  };

  const processBatch = async () => {
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/process-crawl-batch`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to process batch');
      }

      await refreshCurrentJob();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  };

  const manageJob = async (action: 'pause' | 'resume' | 'cancel' | 'delete') => {
    if (!currentJob) return;

    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/manage-crawl`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            action,
            jobId: currentJob.id,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to manage job');
      }

      if (action === 'delete') {
        setCurrentJob(null);
        setPageResults([]);
        setPastJobs((prev) => prev.filter((j) => j.id !== currentJob.id));
      } else {
        await refreshCurrentJob();
        setPastJobs((prev) =>
          prev.map((j) => (j.id === currentJob.id ? data.job : j))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  };

  const formatNumber = (num: number) => {
    return num.toLocaleString();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-12">
            <div className="flex items-center justify-center mb-4">
              <FileText className="w-12 h-12 text-slate-700" />
            </div>
            <h1 className="text-4xl font-bold text-slate-800 mb-3">
              Sitemap Word Counter
            </h1>
            <p className="text-slate-600 text-lg">
              Upload your sitemap XML or CSV file to crawl pages and get total word counts
            </p>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-8 mb-8">
            <div className="mb-6">
              <label htmlFor="title" className="block text-sm font-medium text-slate-700 mb-2">
                Job Title (Optional)
              </label>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Spanish Site Crawl"
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-slate-500 focus:border-slate-500 outline-none"
              />
            </div>

            <div className="mb-6">
              <label className="block text-sm font-medium text-slate-700 mb-3">
                Upload Sitemap XML or CSV
              </label>
              <div className="flex items-center gap-4">
                <label className="flex-1 cursor-pointer">
                  <div className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center hover:border-slate-400 transition-colors">
                    <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                    <p className="text-sm text-slate-600">
                      {file ? file.name : 'Click to select sitemap.xml or urls.csv file'}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".xml,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                XML: Standard sitemap format. CSV: One URL per line or comma-separated
              </p>
            </div>

            {error && (
              <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {error}
              </div>
            )}

            <button
              onClick={handleUpload}
              disabled={!file || uploading}
              className="w-full bg-slate-800 text-white py-3 px-6 rounded-lg font-medium hover:bg-slate-700 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Starting Crawl...
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5" />
                  Start Crawl
                </>
              )}
            </button>
          </div>

          {pastJobs.length > 0 && (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-8">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">
                Recent Crawls
              </h2>
              <div className="space-y-2">
                {pastJobs.map((job) => (
                  <button
                    key={job.id}
                    onClick={() => loadJob(job.id)}
                    className={`w-full text-left p-4 rounded-lg border transition-colors ${
                      currentJob?.id === job.id
                        ? 'border-slate-400 bg-slate-50'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="font-medium text-slate-800 mb-1">
                          {job.title || job.sitemap_filename}
                        </div>
                        <div className="text-sm text-slate-600">
                          {formatNumber(job.total_word_count)} words across {formatNumber(job.pages_crawled)}/{formatNumber(job.total_pages)} pages
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {job.status === 'processing' && (
                          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        )}
                        {job.status === 'completed' && (
                          <CheckCircle className="w-4 h-4 text-green-600" />
                        )}
                        {job.status === 'failed' && (
                          <XCircle className="w-4 h-4 text-red-600" />
                        )}
                        {job.status === 'paused' && (
                          <Pause className="w-4 h-4 text-orange-600" />
                        )}
                        {job.status === 'cancelled' && (
                          <Ban className="w-4 h-4 text-red-600" />
                        )}
                        <span className="text-sm text-slate-600 capitalize">
                          {job.status}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {currentJob && (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-8 mb-8">
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-slate-800 mb-3">
                  {currentJob.title || currentJob.sitemap_filename}
                </h2>
                <div className="flex items-center gap-2 flex-wrap">
                  {currentJob.status === 'processing' && (
                    <button
                      onClick={() => manageJob('pause')}
                      className="flex items-center gap-2 px-4 py-2 text-sm text-orange-600 hover:text-orange-800 hover:bg-orange-50 rounded-lg transition-colors border border-orange-300"
                    >
                      <Pause className="w-4 h-4" />
                      Pause
                    </button>
                  )}
                  {currentJob.status === 'paused' && (
                    <button
                      onClick={() => manageJob('resume')}
                      className="flex items-center gap-2 px-4 py-2 text-sm text-green-600 hover:text-green-800 hover:bg-green-50 rounded-lg transition-colors border border-green-300"
                    >
                      <Play className="w-4 h-4" />
                      Resume
                    </button>
                  )}
                  {['processing', 'paused', 'pending'].includes(currentJob.status) && (
                    <button
                      onClick={() => manageJob('cancel')}
                      className="flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:text-red-800 hover:bg-red-50 rounded-lg transition-colors border border-red-300"
                    >
                      <Ban className="w-4 h-4" />
                      Cancel
                    </button>
                  )}
                  <button
                    onClick={() => manageJob('delete')}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors border border-slate-300"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete
                  </button>
                  <button
                    onClick={refreshCurrentJob}
                    className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Refresh
                  </button>
                  {currentJob.status === 'processing' && (
                    <button
                      onClick={processBatch}
                      className="flex items-center gap-2 px-4 py-2 text-sm text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors border border-blue-300"
                    >
                      <Loader2 className="w-4 h-4" />
                      Process Batch
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div className="bg-slate-50 rounded-lg p-4">
                  <div className="text-sm text-slate-600 mb-1">Status</div>
                  <div className="flex items-center gap-2">
                    {currentJob.status === 'processing' && (
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    )}
                    {currentJob.status === 'completed' && (
                      <CheckCircle className="w-4 h-4 text-green-600" />
                    )}
                    {currentJob.status === 'failed' && (
                      <XCircle className="w-4 h-4 text-red-600" />
                    )}
                    {currentJob.status === 'paused' && (
                      <Pause className="w-4 h-4 text-orange-600" />
                    )}
                    {currentJob.status === 'cancelled' && (
                      <Ban className="w-4 h-4 text-red-600" />
                    )}
                    <span className="font-semibold text-slate-800 capitalize">
                      {currentJob.status}
                    </span>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-lg p-4">
                  <div className="text-sm text-slate-600 mb-1">Total Pages</div>
                  <div className="text-2xl font-bold text-slate-800">
                    {formatNumber(currentJob.total_pages)}
                  </div>
                </div>

                <div className="bg-slate-50 rounded-lg p-4">
                  <div className="text-sm text-slate-600 mb-1">Crawled</div>
                  <div className="text-2xl font-bold text-slate-800">
                    {formatNumber(currentJob.pages_crawled)}
                  </div>
                </div>

                <div className="bg-blue-50 rounded-lg p-4">
                  <div className="text-sm text-blue-700 mb-1">Total Words</div>
                  <div className="text-2xl font-bold text-blue-900">
                    {formatNumber(currentJob.total_word_count)}
                  </div>
                </div>
              </div>

              {pageResults.length > 0 && (() => {
                const languageCounts: Record<string, number> = {};
                pageResults.forEach(result => {
                  if (result.status === 'success' && result.language) {
                    languageCounts[result.language] = (languageCounts[result.language] || 0) + 1;
                  }
                });
                const languages = Object.entries(languageCounts).sort((a, b) => b[1] - a[1]);
                const totalWithLanguage = Object.values(languageCounts).reduce((sum, count) => sum + count, 0);
                const isUniform = languages.length === 1 && languages[0][0] !== 'unknown';

                if (languages.length > 0) {
                  return (
                    <div className={`rounded-lg p-4 mb-6 ${isUniform ? 'bg-green-50 border border-green-200' : 'bg-amber-50 border border-amber-200'}`}>
                      <div className="text-sm font-semibold mb-2 flex items-center gap-2">
                        {isUniform ? (
                          <>
                            <CheckCircle className="w-4 h-4 text-green-600" />
                            <span className="text-green-800">Language Consistency: All pages in {languages[0][0].toUpperCase()}</span>
                          </>
                        ) : (
                          <>
                            <span className="text-amber-800">Languages Detected:</span>
                          </>
                        )}
                      </div>
                      {!isUniform && (
                        <div className="flex flex-wrap gap-2">
                          {languages.map(([lang, count]) => (
                            <span key={lang} className="text-xs bg-white px-2 py-1 rounded border border-amber-300 text-slate-700">
                              {lang.toUpperCase()}: {count} page{count > 1 ? 's' : ''} ({Math.round((count / totalWithLanguage) * 100)}%)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              {currentJob.total_pages > 0 && (
                <div className="mb-6">
                  <div className="flex justify-between text-sm text-slate-600 mb-2">
                    <span>Progress</span>
                    <span>
                      {Math.round((currentJob.pages_crawled / currentJob.total_pages) * 100)}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2">
                    <div
                      className="bg-slate-700 h-2 rounded-full transition-all duration-300"
                      style={{
                        width: `${(currentJob.pages_crawled / currentJob.total_pages) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {pageResults.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold text-slate-800 mb-4">
                    Page Results ({pageResults.filter(r => r.status === 'success').length} successful, {pageResults.filter(r => r.status === 'failed').length} failed)
                  </h3>
                  <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-lg">
                    <table className="w-full">
                      <thead className="bg-slate-50 sticky top-0">
                        <tr>
                          <th className="text-left text-sm font-medium text-slate-600 px-4 py-3">
                            URL
                          </th>
                          <th className="text-center text-sm font-medium text-slate-600 px-4 py-3">
                            Language
                          </th>
                          <th className="text-right text-sm font-medium text-slate-600 px-4 py-3">
                            Word Count
                          </th>
                          <th className="text-center text-sm font-medium text-slate-600 px-4 py-3">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageResults.map((result) => (
                          <tr key={result.id} className="border-t border-slate-100 hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <a
                                href={result.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1 max-w-md truncate"
                              >
                                <span className="truncate">{result.url}</span>
                                <ExternalLink className="w-3 h-3 flex-shrink-0" />
                              </a>
                            </td>
                            <td className="px-4 py-3 text-center">
                              {result.language ? (
                                <span className="text-xs font-medium bg-slate-100 px-2 py-1 rounded text-slate-700">
                                  {result.language.toUpperCase()}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">-</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right text-sm font-medium text-slate-800">
                              {formatNumber(result.word_count)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              {result.status === 'success' ? (
                                <CheckCircle className="w-4 h-4 text-green-600 mx-auto" />
                              ) : (
                                <XCircle className="w-4 h-4 text-red-600 mx-auto" />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
