import React, { useState } from 'react';
import { X, MessageSquare, ExternalLink, Globe } from 'lucide-react';

interface SendMessageModalProps {
  open: boolean;
  targetCount: number;
  targetLabel: string;
  sending: boolean;
  onClose: () => void;
  onSubmit: (message: string) => Promise<void>;
}

export function SendMessageModal({
  open,
  targetCount,
  targetLabel,
  sending,
  onClose,
  onSubmit,
}: SendMessageModalProps) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Enter a message to send.');
      return;
    }
    setError(null);
    try {
      await onSubmit(trimmed);
      setMessage('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Send message to Chrome browser"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 text-green-800 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">Send Message</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600">
            Target: <span className="font-semibold text-slate-900">{targetLabel}</span>{' '}
            <span className="text-slate-400">·</span>{' '}
            <span className="tabular-nums">{targetCount} browser{targetCount === 1 ? '' : 's'}</span>
          </p>

          <div>
            <label htmlFor="pwx-cmd-message" className="block text-xs font-medium text-slate-700 mb-1.5">
              Notification text
            </label>
            <textarea
              id="pwx-cmd-message"
              rows={3}
              maxLength={240}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Please save your work and reconnect to the company Wi-Fi."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
            />
            <p className="text-xs text-slate-400 mt-1 text-right tabular-nums">
              {message.length}/240
            </p>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
            >
              {sending ? 'Sending...' : 'Send Message'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface LaunchUrlModalProps {
  open: boolean;
  targetCount: number;
  targetLabel: string;
  sending: boolean;
  onClose: () => void;
  onSubmit: (url: string) => Promise<void>;
}

export function LaunchUrlModal({
  open,
  targetCount,
  targetLabel,
  sending,
  onClose,
  onSubmit,
}: LaunchUrlModalProps) {
  const [url, setUrl] = useState('https://');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setError('Only http:// and https:// URLs are allowed.');
        return;
      }
      setError(null);
      await onSubmit(parsed.toString());
      setUrl('https://');
      onClose();
    } catch {
      setError('Enter a valid URL starting with https:// or http://.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Launch URL on Chrome browser"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <ExternalLink className="w-4 h-4 text-green-800 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">Launch Website</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600">
            Target: <span className="font-semibold text-slate-900">{targetLabel}</span>{' '}
            <span className="text-slate-400">·</span>{' '}
            <span className="tabular-nums">{targetCount} browser{targetCount === 1 ? '' : 's'}</span>
          </p>

          <div>
            <label htmlFor="pwx-cmd-url" className="block text-xs font-medium text-slate-700 mb-1.5">
              Website URL
            </label>
            <input
              id="pwx-cmd-url"
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://classroom.google.com"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
            />
            <p className="text-xs text-slate-500 mt-1.5">
              Opens in a new tab on the selected browser(s) at the next extension check-in.
            </p>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
            >
              {sending ? 'Launching...' : 'Launch URL'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AddManualBrowserModalProps {
  open: boolean;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (data: {
    machineName: string;
    osPlatform: string;
    osVersion: string;
    chromeVersion: string;
    orgUnitPath: string;
    signedInUsers: string;
  }) => Promise<void>;
}

export function AddManualBrowserModal({
  open,
  submitting,
  onClose,
  onSubmit,
}: AddManualBrowserModalProps) {
  const [machineName, setMachineName] = useState('');
  const [osPlatform, setOsPlatform] = useState('ChromeOS');
  const [osVersion, setOsVersion] = useState('134');
  const [chromeVersion, setChromeVersion] = useState('134.0');
  const [orgUnitPath, setOrgUnitPath] = useState('/');
  const [signedInUsers, setSignedInUsers] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!machineName.trim()) {
      setError('Machine name is required.');
      return;
    }
    setError(null);
    try {
      await onSubmit({
        machineName,
        osPlatform,
        osVersion,
        chromeVersion,
        orgUnitPath,
        signedInUsers,
      });
      setMachineName('');
      setSignedInUsers('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save browser.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Register Chrome browser"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-green-800 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">
              Register Chrome Browser &amp; Profile
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pwx-man-name" className="block text-xs font-medium text-slate-700 mb-1">
                Machine name
              </label>
              <input
                id="pwx-man-name"
                type="text"
                required
                placeholder="ROOM-204-CB01"
                value={machineName}
                onChange={(e) => setMachineName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="pwx-man-os" className="block text-xs font-medium text-slate-700 mb-1">
                OS platform
              </label>
              <select
                id="pwx-man-os"
                value={osPlatform}
                onChange={(e) => setOsPlatform(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="ChromeOS">ChromeOS</option>
                <option value="Windows">Windows</option>
                <option value="macOS">macOS</option>
                <option value="Linux">Linux</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pwx-man-osv" className="block text-xs font-medium text-slate-700 mb-1">
                OS version
              </label>
              <input
                id="pwx-man-osv"
                type="text"
                value={osVersion}
                onChange={(e) => setOsVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="pwx-man-cv" className="block text-xs font-medium text-slate-700 mb-1">
                Chrome version
              </label>
              <input
                id="pwx-man-cv"
                type="text"
                value={chromeVersion}
                onChange={(e) => setChromeVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="pwx-man-ou" className="block text-xs font-medium text-slate-700 mb-1">
                Org unit
              </label>
              <input
                id="pwx-man-ou"
                type="text"
                value={orgUnitPath}
                onChange={(e) => setOrgUnitPath(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pwx-man-users" className="block text-xs font-medium text-slate-700 mb-1">
              Signed-in Google Workspace email(s), comma-separated
            </label>
            <input
              id="pwx-man-users"
              type="text"
              placeholder="alex@pwxglobal.com, support@pwxglobal.com"
              value={signedInUsers}
              onChange={(e) => setSignedInUsers(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Browser'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
