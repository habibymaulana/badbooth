import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, RefreshCw, Copy, Check, ArrowLeft } from 'lucide-react';
import { Button } from './components';
import { deliveryRequest } from './delivery';

const EVENTS = [
  { id: 'all', label: 'All events' },
  { id: 'session_created', label: 'session_created' },
  { id: 'email_sent', label: 'email_sent' },
  { id: 'email_failed', label: 'email_failed' },
  { id: 'cleanup_completed', label: 'cleanup_completed' },
];

const PSQL_CMD =
  'psql -U apple -d badbooth -c "SELECT id, timestamp, event, status, mode, session_id, recipient_domain, expires_at, removed, examined FROM activity_logs ORDER BY timestamp DESC;"';

export function LogsViewer() {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async (selected = filter, signal) => {
    setLoading(true);
    setError('');
    try {
      const qs = selected === 'all' ? '?limit=100' : `?event=${encodeURIComponent(selected)}&limit=100`;
      const res = await deliveryRequest(`logs${qs}`, { signal });
      const json = await res.json();
      if (!signal?.aborted) setData(json);
    } catch (e) {
      if (!signal?.aborted) setError(e.message || 'Could not load SQL logs.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    const controller = new AbortController();
    load(filter, controller.signal);
    return () => controller.abort();
  }, [filter, load]);

  async function copyQuery() {
    try {
      await navigator.clipboard.writeText(PSQL_CMD);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Ignore clipboard errors when unavailable. */
    }
  }

  return (
    <main id="main" className="page logs-page">
      <div className="logs-topbar">
        <Link className="text-link" to="/home">
          <ArrowLeft size={16} /> Back to studio
        </Link>
        <span className="eyebrow logs-badge">
          <Database size={13} />{' '}
          {data ? `POSTGRESQL · ${data.database} · ${data.table}` : 'POSTGRESQL · BADBOOTH'}
        </span>
      </div>

      <div className="page-heading logs-heading">
        <div>
          <span className="eyebrow">LOCAL SQL TELEMETRY</span>
          <h1>
            Activity <span className="serif">logs.</span>
          </h1>
          <p>
            Non-PII session, email, and cleanup history persisted in local PostgreSQL.
          </p>
        </div>
        <Button secondary onClick={() => load(filter)} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'spin' : undefined} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>

      {data && (
        <div className="logs-stats">
          <article>
            <span className="eyebrow">TOTAL ROWS</span>
            <strong>{data.total}</strong>
          </article>
          <article>
            <span className="eyebrow">SESSION_CREATED</span>
            <strong>{data.counts?.session_created ?? 0}</strong>
          </article>
          <article>
            <span className="eyebrow">EMAIL_SENT</span>
            <strong>{data.counts?.email_sent ?? 0}</strong>
          </article>
          <article>
            <span className="eyebrow">CLEANUP_COMPLETED</span>
            <strong>{data.counts?.cleanup_completed ?? 0}</strong>
          </article>
        </div>
      )}

      <div className="logs-toolbar">
        <div className="logs-filters" role="group" aria-label="Filter logs by event">
          {EVENTS.map((ev) => (
            <button
              key={ev.id}
              type="button"
              className={`logs-filter-btn ${filter === ev.id ? 'selected' : ''}`}
              aria-pressed={filter === ev.id}
              onClick={() => setFilter(ev.id)}
            >
              {ev.label}
            </button>
          ))}
        </div>
        <button type="button" className="text-link logs-copy" onClick={copyQuery}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied psql command' : 'Copy psql command'}
        </button>
      </div>

      {error ? (
        <div className="error" role="alert">
          {error} Start local mode with <code>npm run dev:local</code> and ensure local PostgreSQL
          logging is configured in <code>.env.local</code>.
        </div>
      ) : (
        <div className="logs-table-wrap">
          <table className="logs-table">
            <thead>
              <tr>
                <th>id</th>
                <th>timestamp</th>
                <th>event</th>
                <th>status</th>
                <th>mode</th>
                <th>session_id</th>
                <th>recipient_domain</th>
                <th>expires_at</th>
                <th>removed</th>
                <th>examined</th>
              </tr>
            </thead>
            <tbody>
              {!loading && data?.rows?.length === 0 ? (
                <tr>
                  <td colSpan={10} className="logs-empty">
                    No activity logs recorded yet for this filter.
                  </td>
                </tr>
              ) : (
                (data?.rows || []).map((row) => (
                  <tr key={row.id}>
                    <td className="mono">{row.id}</td>
                    <td className="mono">{row.timestamp}</td>
                    <td>
                      <span className={`log-pill log-${row.event}`}>{row.event}</span>
                    </td>
                    <td>
                      <span className={`log-status status-${row.status}`}>{row.status}</span>
                    </td>
                    <td className="mono">{row.mode || <em className="null">NULL</em>}</td>
                    <td className="mono">{row.session_id || <em className="null">NULL</em>}</td>
                    <td className="mono">
                      {row.recipient_domain || <em className="null">NULL</em>}
                    </td>
                    <td className="mono">{row.expires_at || <em className="null">NULL</em>}</td>
                    <td className="mono num">
                      {row.removed !== null && row.removed !== undefined ? (
                        row.removed
                      ) : (
                        <em className="null">NULL</em>
                      )}
                    </td>
                    <td className="mono num">
                      {row.examined !== null && row.examined !== undefined ? (
                        row.examined
                      ) : (
                        <em className="null">NULL</em>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
