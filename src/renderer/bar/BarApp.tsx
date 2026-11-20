import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/contracts/app';

export function BarApp() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void window.awa.app
      .getInfo()
      .then((value) => {
        if (!cancelled) {
          setInfo(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Falha ao carregar informações do app.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="bar" aria-label="AWA">
      <div className="bar__brand">
        <span className="bar__dot" aria-hidden="true" />
        <span className="bar__title">AWA — Harness</span>
      </div>
      <span className={error ? 'bar__meta bar__meta--error' : 'bar__meta'}>
        {error ?? (info ? `v${info.version} · ${info.platform}` : 'Carregando…')}
      </span>
      <button
        type="button"
        className="bar__button"
        onClick={() => {
          void window.awa.app.openSettings();
        }}
      >
        Abrir Settings
      </button>
    </main>
  );
}
