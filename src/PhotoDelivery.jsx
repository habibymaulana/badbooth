import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Share2, Download, ShieldCheck, ArrowRight } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from './components';
import { shareFile, deliveryRequest } from './delivery';

function useConfiguration() {
  const [config, setConfig] = useState({
    enabled: false,
    emailEnabled: false,
    sqlLogEnabled: false,
    maxBytes: 0,
  });
  useEffect(() => {
    const controller = new AbortController();
    deliveryRequest('config', { signal: controller.signal })
      .then((r) => r.json())
      .then((c) =>
        setConfig({
          enabled: c.enabled === true,
          emailEnabled: c.emailEnabled === true,
          sqlLogEnabled: c.sqlLogEnabled === true,
          maxBytes: Number(c.maxBytes) || 0,
        }),
      )
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return config;
}

export function PhotoDelivery({ file, disabled = false }) {
  const isCloud = typeof location !== 'undefined' && location.protocol === 'https:';
  const config = useConfiguration();
  const lock = useRef(false);
  const [sharing, setSharing] = useState(false);
  const [status, setStatus] = useState('');
  const [consent, setConsent] = useState(false);
  const [session, setSession] = useState(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [emailConsent, setEmailConsent] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    setSession(null);
    setQr('');
    setConsent(false);
    setEmailConsent(false);
    setExpired(false);
    setStatus('');
  }, [file]);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        setExpired(true);
        setQr('');
      },
      Math.max(0, session.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session]);

  async function share() {
    if (lock.current || !file || disabled) return;
    lock.current = true;
    setSharing(true);
    setStatus('');
    try {
      const outcome = await shareFile(file);
      setStatus(
        outcome === 'shared'
          ? 'Photo passed to your share app.'
          : outcome === 'cancelled'
            ? 'Sharing cancelled.'
            : 'File sharing is unavailable. Your PNG download has started.',
      );
    } catch {
      setStatus('Could not share the photo. Please use Download PNG.');
    } finally {
      lock.current = false;
      setSharing(false);
    }
  }

  async function upload() {
    if (!consent || busy || !file || disabled) return;
    setBusy(true);
    setStatus('');
    try {
      const r = await deliveryRequest('session', {
        body: file,
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Artwork-Type': 'image/png',
          'X-Upload-Consent': 'yes',
          'X-Session-Mode': 'camera',
        },
      });
      const s = await r.json();
      const url = new URL(s.url);
      const sameLocalHttp =
        url.protocol === 'http:' &&
        (url.hostname === '127.0.0.1' || url.hostname === 'localhost') &&
        url.port === location.port;
      if (
        (url.protocol !== 'https:' && !sameLocalHttp) ||
        url.pathname !== '/gallery' ||
        !url.hash.startsWith('#access=') ||
        !Number.isFinite(s.expiresAt) ||
        s.expiresAt <= Date.now() ||
        !s.emailToken
      ) {
        throw Error('The server did not return a valid private link.');
      }
      setSession(s);
      setExpired(false);
      try {
        setQr(
          await QRCode.toDataURL(s.url, {
            width: 328,
            margin: 4,
            errorCorrectionLevel: 'M',
            color: { dark: '#171717', light: '#F7F6F2' },
          }),
        );
      } catch {
        setStatus('Private link created. QR rendering is unavailable; use the link below.');
      }
    } catch (e) {
      setStatus(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function send(e) {
    e.preventDefault();
    if (!emailConsent || busy || expired || !session) return;
    setBusy(true);
    setStatus('');
    try {
      await deliveryRequest('email', {
        token: session.emailToken,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, consent: true }),
      });
      setStatus(
        isCloud
          ? 'Email accepted for delivery. Please check your inbox.'
          : 'Email accepted for delivery via n8n. Please check your inbox.',
      );
    } catch (e) {
      setStatus(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="photo-delivery">
      <Button secondary onClick={share} disabled={sharing || !file || disabled}>
        <Share2 size={17} />
        {sharing ? 'Opening share…' : 'Share Photo'}
      </Button>
      <p className="small-note delivery-hint">
        SHARES THE ACTUAL PNG THROUGH YOUR DEVICE. NO UPLOAD.
      </p>
      <details className="cloud-delivery">
        <summary>
          {isCloud ? 'Private session delivery' : 'Local link & email delivery'}{' '}
          <span>{config.enabled ? 'Optional' : 'Unavailable'}</span>
        </summary>
        {!config.enabled ? (
          <p>
            {isCloud
              ? 'Private links, QR codes, and email delivery are not configured. Your artwork stays in this browser; download or share the PNG above.'
              : 'Local links, QR codes, and n8n email delivery are not configured. Your artwork stays in this browser; download or share the PNG above.'}
          </p>
        ) : (
          <>
            <p>
              {isCloud
                ? 'Upload only this finished strip to private storage for 24 hours. Scheduled cleanup removes expired cloud files. Anyone with the link or QR can view it. Emailed copies stay in the recipient inbox.'
                : 'Save only this finished strip in local session storage for 24 hours. Hourly n8n cleanup deletes expired local files. Anyone on this machine with the link can view it. Emailed copies stay in the recipient inbox.'}
            </p>
            {!session ? (
              <>
                <label className="delivery-consent">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  {isCloud
                    ? 'I agree to upload this finished PNG for private delivery.'
                    : 'I agree to save this finished PNG locally for 24-hour link and email delivery.'}
                </label>
                <Button
                  secondary
                  onClick={upload}
                  disabled={!consent || busy || !file || (config.maxBytes > 0 && file.size > config.maxBytes)}
                >
                  {busy
                    ? isCloud
                      ? 'Creating private link…'
                      : 'Creating local link…'
                    : isCloud
                      ? 'Create 24-hour private link'
                      : 'Create 24-hour local link'}
                </Button>
                {file && config.maxBytes > 0 && file.size > config.maxBytes && (
                  <p>
                    {isCloud ? 'Cloud' : 'Local'} delivery supports PNGs up to 3 MB. Your local
                    download is unaffected.
                  </p>
                )}
              </>
            ) : expired ? (
              <p role="status">
                {isCloud
                  ? 'This private session has expired. Download your PNG above to keep it.'
                  : 'This local session has expired. Download your PNG above to keep it.'}
              </p>
            ) : (
              <div className="private-session">
                {qr && (
                  <img
                    className="delivery-qr"
                    src={qr}
                    alt="Scan to open this artwork’s private session"
                  />
                )}
                <a className="text-link" href={session.url} target="_blank" rel="noopener noreferrer">
                  Open private artwork
                </a>
                <p>Expires {new Date(session.expiresAt).toLocaleString()}. Keep this link private.</p>
                <button
                  className="text-link"
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(session.url);
                      setStatus('Private link copied.');
                    } catch {
                      setStatus('Copy is unavailable. Open the private artwork link to copy it.');
                    }
                  }}
                >
                  Copy private link
                </button>
                {config.emailEnabled ? (
                  <form onSubmit={send}>
                    <label>
                      Email address
                      <input
                        type="email"
                        required
                        maxLength={254}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                        placeholder="you@example.com"
                      />
                    </label>
                    <label className="delivery-consent">
                      <input
                        type="checkbox"
                        checked={emailConsent}
                        onChange={(e) => setEmailConsent(e.target.checked)}
                      />
                      Send this PNG strip and private link to the address above.
                    </label>
                    <Button secondary type="submit" disabled={!emailConsent || busy}>
                      {busy
                        ? isCloud
                          ? 'Requesting delivery…'
                          : 'Sending via n8n…'
                        : 'Email strip & link'}
                    </Button>
                  </form>
                ) : (
                  <p>Email delivery is not configured. You can still use the private link or QR.</p>
                )}
              </div>
            )}
          </>
        )}
      </details>
      <p className="delivery-status" role="status" aria-live="polite">
        {status}
      </p>
      <p className="delivery-note">
        <ShieldCheck size={14} />{' '}
        {session
          ? isCloud
            ? 'Private copy created only with your consent.'
            : 'Saved locally only with your consent.'
          : isCloud
            ? 'Your artwork stays local unless you choose optional delivery.'
            : 'Your artwork stays in memory unless you choose local delivery.'}
      </p>
      {config.sqlLogEnabled && (
        <p className="delivery-note">
          <Link className="text-link" to="/logs">
            View SQL activity logs
          </Link>
        </p>
      )}
    </div>
  );
}

export function PrivateGallery() {
  const isCloud = typeof location !== 'undefined' && location.protocol === 'https:';
  const [state, setState] = useState({ loading: true });
  const [url, setUrl] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let objectURL;
    let timer;
    const token = new URLSearchParams(location.hash.slice(1)).get('access');
    if (!token) {
      setState({ loading: false, error: 'This private link is incomplete.' });
      return;
    }
    deliveryRequest('artwork', { token, signal: controller.signal })
      .then(async (r) => {
        const expiresAt = Number(r.headers.get('X-Session-Expires'));
        if (!expiresAt || expiresAt <= Date.now()) {
          throw Error('This private session has expired.');
        }
        const blob = await r.blob();
        if (blob.type !== 'image/png') throw Error('This artwork is unavailable.');
        if (controller.signal.aborted) return;
        objectURL = URL.createObjectURL(blob);
        setUrl(objectURL);
        setState({ loading: false, expiresAt, mode: r.headers.get('X-Session-Mode') });
        timer = setTimeout(() => {
          URL.revokeObjectURL(objectURL);
          setUrl('');
          setState({ loading: false, error: 'This private session has expired.' });
        }, expiresAt - Date.now());
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setState({
            loading: false,
            error: e.status === 410 ? 'This private session has expired.' : e.message,
          });
        }
      });
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, []);

  return (
    <main id="main" className="page gallery-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{isCloud ? 'PRIVATE SESSION' : 'LOCAL PRIVATE SESSION'}</span>
          <h1>
            A little bad. <span className="serif">All yours.</span>
          </h1>
          <p>
            {isCloud
              ? 'Private 24-hour delivery hosted by badbooth.'
              : 'Temporary local session hosted by badbooth.'}
          </p>
        </div>
      </div>
      {state.loading ? (
        <p role="status">Opening your artwork…</p>
      ) : state.error ? (
        <div className="gallery-error">
          <p className="error" role="alert">
            {state.error}
          </p>
          <Link className="button" to="/home">
            Back to badbooth <ArrowRight size={17} />
          </Link>
        </div>
      ) : (
        <div className="result-page gallery-layout">
          <div className="result-copy">
            <p>
              Link expires {new Date(state.expiresAt).toLocaleString()}. Anyone with this link can
              view it. Save a copy before it expires.
            </p>
            <a className="button" href={url} download="badbooth-private.png">
              Download PNG <Download size={18} />
            </a>
            <div className="result-links">
              <Link className="text-link" to="/home">
                Return home
              </Link>
            </div>
          </div>
          <div className="strip-workspace result-strip gallery-strip">
            <img src={url} alt="Finished private session artwork" />
            <span className="preview-caption">MADE FOR THE MOMENTS THAT MATTER.</span>
          </div>
        </div>
      )}
    </main>
  );
}
