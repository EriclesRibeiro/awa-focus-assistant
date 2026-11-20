import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/contracts/app';
import { InlineError } from '../../shared/components/inline-error';
import { Spinner } from '../../shared/components/spinner';
import { messageFor } from '../../shared/format/errors';
import styles from '../styles/settings.module.css';

export function AboutCard() {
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
          setError(messageFor(result.error));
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
    <section className={styles.card} aria-labelledby="settings-about-title">
      <header className={styles.cardHeader}>
        <div>
          <p className={styles.eyebrow}>Sobre</p>
          <h2 id="settings-about-title" className={styles.cardTitle}>
            AWA
          </h2>
        </div>
      </header>
      {error ? <InlineError message={error} /> : null}
      {info ? (
        <dl className={styles.facts}>
          <div className={styles.fact}>
            <dt>Versão</dt>
            <dd>{info.version}</dd>
          </div>
          <div className={styles.fact}>
            <dt>Plataforma</dt>
            <dd>{info.platform}</dd>
          </div>
        </dl>
      ) : error ? null : (
        <Spinner label="Carregando informações do app" />
      )}
    </section>
  );
}
