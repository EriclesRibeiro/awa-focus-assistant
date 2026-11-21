import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/contracts/app';
import type { SettingsState } from '@shared/contracts/settings';
import { StatusDot } from '../../shared/components/status-dot';
import { platformLabel } from '../../shared/format/relative-time';
import { connectionLabel, connectionTone } from '../../shared/format/state';
import styles from '../styles/settings.module.css';

export function SettingsFooter({ state }: { state: SettingsState }) {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.awa.app
      .getInfo()
      .then((result) => {
        if (!cancelled && result.ok) {
          setInfo(result.value);
        }
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const status = state.connection.status;
  const tone = status === 'offline' ? 'danger' : connectionTone(status);

  return (
    <footer className={styles.footer}>
      <span className={styles.footerStatus}>
        <StatusDot tone={tone} />
        <span>{connectionLabel(status)}</span>
      </span>
      <span className={styles.footerMeta}>
        {info ? `AWA ${info.version} · ${platformLabel(info.platform)}` : 'AWA'}
      </span>
    </footer>
  );
}
