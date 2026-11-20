import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/contracts/app';

export function SettingsApp() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void window.awa.app
      .getInfo()
      .then((result) => {
        if (cancelled) {
          return;
        }
        if (result.ok) {
          setInfo(result.value);
        } else {
          setError(result.error.message);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Não foi possível carregar as informações do app.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="settings">
      <header className="settings__header">
        <div>
          <p className="settings__eyebrow">AWA</p>
          <h1 className="settings__title">Settings — Harness</h1>
          <p className="settings__subtitle">Walking skeleton do segundo renderer.</p>
        </div>
        <button type="button" className="settings__button" onClick={() => window.close()}>
          Fechar
        </button>
      </header>

      <section className="settings__card" aria-labelledby="skeleton-title">
        <h2 id="skeleton-title">Walking skeleton</h2>
        <p>
          Esta janela prova que Settings é um bundle separado da barra e recebe a versão pelo IPC de
          saúde.
        </p>
        <dl className="settings__facts">
          <div className="settings__fact">
            <dt>Versão</dt>
            <dd>{info?.version ?? (error ? '—' : 'Carregando…')}</dd>
          </div>
          <div className="settings__fact">
            <dt>Plataforma</dt>
            <dd>{info?.platform ?? (error ? '—' : 'Carregando…')}</dd>
          </div>
        </dl>
        {error ? <p role="alert">{error}</p> : null}
      </section>
    </main>
  );
}
