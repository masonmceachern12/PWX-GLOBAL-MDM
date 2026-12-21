import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, RefreshCw, Store, X } from 'lucide-react';
import { createAndroidWebToken } from '../services/mdmApiService';

export type ManagedPlayTargetBucket = 'force' | 'available' | 'blocked' | 'kiosk';

interface ManagedPlayIframeModalProps {
  isOpen: boolean;
  accessToken: string;
  enterpriseName: string;
  mode?: 'store' | 'mcm';
  packageName?: string;
  title?: string;
  initialBucket?: ManagedPlayTargetBucket;
  onClose: () => void;
  onSelectApp: (packageName: string, bucket: ManagedPlayTargetBucket) => void;
  onConfigUpdated?: (packageName: string, mcmId: string, configName?: string) => void;
}

interface GapiIframeHandle {
  register: (
    eventName: string,
    handler: (event: Record<string, unknown>) => void,
    filter?: unknown
  ) => void;
  closeSelf?: () => void;
}

interface GapiIframesApi {
  CROSS_ORIGIN_IFRAMES_FILTER: unknown;
  getContext: () => {
    openChild: (options: {
      url: string;
      where: HTMLElement;
      attributes: Record<string, string>;
    }) => GapiIframeHandle;
  };
}

interface GapiGlobal {
  load: (moduleName: string, callback: () => void) => void;
  iframes?: GapiIframesApi;
}

declare global {
  interface Window {
    gapi?: GapiGlobal;
  }
}

const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';
let gapiLoadPromise: Promise<GapiGlobal> | null = null;

function loadGapiScript(): Promise<GapiGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Managed Google Play can only load in a browser.'));
  }
  if (window.gapi?.iframes) {
    return Promise.resolve(window.gapi);
  }
  if (gapiLoadPromise) {
    return gapiLoadPromise;
  }

  gapiLoadPromise = new Promise<GapiGlobal>((resolve, reject) => {
    const finishLoad = () => {
      if (!window.gapi) {
        gapiLoadPromise = null;
        reject(new Error('Google iframe script loaded without gapi runtime.'));
        return;
      }
      window.gapi.load('gapi.iframes', () => {
        if (window.gapi?.iframes) {
          resolve(window.gapi);
        } else {
          gapiLoadPromise = null;
          reject(new Error('Google gapi.iframes module failed to initialize.'));
        }
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GAPI_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.gapi) {
        finishLoad();
      } else {
        existing.addEventListener('load', finishLoad, { once: true });
        existing.addEventListener(
          'error',
          () => {
            gapiLoadPromise = null;
            reject(new Error('Failed to load Google API script. Check ad blockers or network access.'));
          },
          { once: true }
        );
      }
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = finishLoad;
    script.onerror = () => {
      gapiLoadPromise = null;
      reject(new Error('Failed to load https://apis.google.com/js/api.js. Check ad blockers or network access.'));
    };
    document.head.appendChild(script);
  });

  return gapiLoadPromise;
}

function extractPackageName(event: Record<string, unknown>): string | null {
  const rawPkg =
    typeof event.packageName === 'string'
      ? event.packageName
      : typeof event.productId === 'string'
      ? event.productId.replace(/^app:/i, '')
      : '';
  const cleaned = rawPkg.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function extractMcmId(event: Record<string, unknown>): string | null {
  const raw = typeof event.mcmId === 'string' ? event.mcmId.trim() : '';
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(raw)) {
    return null;
  }
  return raw;
}

const BUCKET_OPTIONS: ReadonlyArray<{ id: ManagedPlayTargetBucket; label: string }> = [
  { id: 'force', label: 'Force Install' },
  { id: 'available', label: 'Available' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'kiosk', label: 'Kiosk App' },
];

export function ManagedPlayIframeModal({
  isOpen,
  accessToken,
  enterpriseName,
  mode = 'store',
  packageName,
  title,
  initialBucket = 'force',
  onClose,
  onSelectApp,
  onConfigUpdated,
}: ManagedPlayIframeModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const targetBucketRef = useRef<ManagedPlayTargetBucket>(initialBucket);
  const onSelectAppRef = useRef(onSelectApp);
  const onConfigUpdatedRef = useRef(onConfigUpdated);

  const [targetBucket, setTargetBucket] = useState<ManagedPlayTargetBucket>(initialBucket);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [addedApps, setAddedApps] = useState<Array<{ pkg: string; bucket: ManagedPlayTargetBucket }>>([]);
  const [savedConfig, setSavedConfig] = useState<{ mcmId: string; name?: string } | null>(null);

  useEffect(() => {
    setTargetBucket(initialBucket);
    targetBucketRef.current = initialBucket;
  }, [initialBucket, isOpen]);

  useEffect(() => {
    targetBucketRef.current = targetBucket;
  }, [targetBucket]);

  useEffect(() => {
    onSelectAppRef.current = onSelectApp;
  }, [onSelectApp]);

  useEffect(() => {
    onConfigUpdatedRef.current = onConfigUpdated;
  }, [onConfigUpdated]);

  const initPlayIframe = useCallback(async () => {
    if (!isOpen || !accessToken || !enterpriseName) return;
    if (window.location.protocol !== 'https:') {
      setError('Managed Google Play requires an HTTPS URL to embed safely.');
      return;
    }

    if (mode === 'mcm' && (!packageName || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$/.test(packageName))) {
      setError('A valid Android package name is required to open Managed Configurations.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [gapi, webToken] = await Promise.all([
        loadGapiScript(),
        createAndroidWebToken(accessToken, enterpriseName, window.location.origin),
      ]);

      const container = containerRef.current;
      if (!container || !gapi.iframes) return;

      container.replaceChildren();

      const iframeUrl =
        mode === 'mcm' && packageName
          ? `https://play.google.com/managed/mcm?token=${encodeURIComponent(
              webToken.value
            )}&packageName=${encodeURIComponent(packageName)}`
          : `https://play.google.com/work/embedded/search?token=${encodeURIComponent(
              webToken.value
            )}&mode=SELECT`;

      const iframe = gapi.iframes.getContext().openChild({
        url: iframeUrl,
        where: container,
        attributes: {
          style: 'width: 100%; height: 100%; border: 0;',
          scrolling: 'yes',
        },
      });

      if (mode === 'mcm' && packageName) {
        iframe.register(
          'onconfigupdated',
          (event: Record<string, unknown>) => {
            const mcmId = extractMcmId(event || {});
            if (!mcmId) return;
            const name = typeof event.name === 'string' ? event.name.trim() : undefined;
            setSavedConfig({ mcmId, name });
            onConfigUpdatedRef.current?.(packageName, mcmId, name);
          },
          gapi.iframes.CROSS_ORIGIN_IFRAMES_FILTER
        );
      } else {
        iframe.register(
          'onproductselect',
          (event: Record<string, unknown>) => {
            const pkg = extractPackageName(event || {});
            if (!pkg) return;
            const bucket = targetBucketRef.current;
            onSelectAppRef.current(pkg, bucket);
            setAddedApps((prev) => {
              const filtered = prev.filter((item) => item.pkg !== pkg);
              return [{ pkg, bucket }, ...filtered].slice(0, 12);
            });
          },
          gapi.iframes.CROSS_ORIGIN_IFRAMES_FILTER
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : mode === 'mcm'
          ? 'Unable to open Managed Configurations.'
          : 'Unable to open Managed Google Play store.'
      );
    } finally {
      setLoading(false);
    }
  }, [isOpen, accessToken, enterpriseName, mode, packageName]);

  useEffect(() => {
    if (!isOpen) {
      setAddedApps([]);
      setSavedConfig(null);
      setError(null);
      containerRef.current?.replaceChildren();
      return;
    }
    void initPlayIframe();
    const container = containerRef.current;
    return () => {
      container?.replaceChildren();
    };
  }, [isOpen, reloadNonce, initPlayIframe]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Managed Google Play App Picker"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-6xl h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-green-50 border border-green-200 flex items-center justify-center text-green-800 shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                {title || (mode === 'mcm' ? 'Managed Configurations' : 'Managed Google Play')}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {mode === 'mcm' ? (
                  <>
                    Create or update a configuration profile for{' '}
                    <span className="font-mono text-slate-700">{packageName}</span>, then save your policy.
                  </>
                ) : (
                  <>
                    Click <strong className="font-semibold text-slate-700">Select</strong> on any app to add it to your policy draft, then save the policy.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {mode === 'store' && (
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                {BUCKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetBucket(opt.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      targetBucket === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              title="Refresh Managed Google Play token and frame"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Reload</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
            >
              <span>Done</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Managed Google Play"
              className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="relative flex-1 min-h-0 bg-slate-50">
          {error ? (
            <div className="h-full flex items-center justify-center p-6">
              <div className="max-w-lg bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3 text-xs text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                  <div className="space-y-1">
                    <p className="font-bold">Could not load Managed Google Play</p>
                    <p>{error}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="px-3 py-1.5 font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
                >
                  Try Again
                </button>
              </div>
            </div>
          ) : (
            <>
              {loading && (
                <div className="absolute inset-0 z-10 bg-white/80 flex items-center justify-center gap-2 text-xs font-semibold text-slate-700">
                  <RefreshCw className="w-4 h-4 animate-spin text-green-800" />
                  <span>Loading Managed Google Play store...</span>
                </div>
              )}
              <div ref={containerRef} className="w-full h-full" />
            </>
          )}
        </div>

        {/* Footer confirmation bar */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          {mode === 'mcm' ? (
            savedConfig ? (
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="inline-flex items-center gap-1 font-semibold text-green-800 shrink-0">
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved profile:</span>
                </span>
                <span className="font-mono text-slate-700 truncate">
                  {savedConfig.name ? `${savedConfig.name} (${savedConfig.mcmId})` : savedConfig.mcmId}
                </span>
              </div>
            ) : (
              <span className="text-slate-500">
                Save a profile inside Google&apos;s form to automatically link its template ID to{' '}
                <span className="font-mono text-slate-700">{packageName}</span>.
              </span>
            )
          ) : addedApps.length === 0 ? (
            <span className="text-slate-500">
              Adding selected apps to:{' '}
              <strong className="font-semibold text-slate-800">
                {BUCKET_OPTIONS.find((b) => b.id === targetBucket)?.label}
              </strong>
              . You can also manage Private Apps, Web Apps, and Store Layout directly inside the frame.
            </span>
          ) : (
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="inline-flex items-center gap-1 font-semibold text-green-800 shrink-0">
                <Check className="w-3.5 h-3.5" />
                <span>Added {addedApps.length}:</span>
              </span>
              <span className="font-mono text-slate-700 truncate">
                {addedApps
                  .slice(0, 4)
                  .map((a) => `${a.pkg} (${a.bucket})`)
                  .join(', ')}
                {addedApps.length > 4 ? ` +${addedApps.length - 4} more` : ''}
              </span>
            </div>
          )}
          <span className="text-slate-500 shrink-0">
            Click <strong>Done</strong> then <strong>Save Policy to Google Android API</strong> to push changes.
          </span>
        </div>
      </div>
    </div>
  );
}
