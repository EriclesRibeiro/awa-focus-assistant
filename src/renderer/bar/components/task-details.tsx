import type { IpcResult } from '@shared/contracts/ipc';
import type { WorkItemSummary } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import { Button } from '../../shared/components/button';
import { InlineError } from '../../shared/components/inline-error';
import { Spinner } from '../../shared/components/spinner';
import type { DetailsEntry } from '../../shared/stores/bar-store';
import { messageFor } from '../../shared/format/errors';
import { useCommand } from '../../shared/hooks/use-command';
import { EmptyState } from './empty-state';
import styles from '../styles/bar.module.css';

const MAX_RENDER_CHARS = 64_000;

export interface TaskDetailsProps {
  focus: FocusSnapshot['focus'];
  task: WorkItemSummary | undefined;
  entry: DetailsEntry | undefined;
  onOpenWorkItem: (workItemId: number) => Promise<IpcResult<unknown>>;
  onRetry: (workItemId: number) => void;
}

export function TaskDetails({ focus, task, entry, onOpenWorkItem, onRetry }: TaskDetailsProps) {
  const open = useCommand(onOpenWorkItem);

  if (!focus) {
    return (
      <EmptyState
        title="Nenhuma task em foco"
        description="Selecione uma task na aba Tasks para ver os detalhes."
      />
    );
  }

  if (!entry || entry.status === 'loading') {
    return (
      <div className={styles.detailsLoading}>
        <Spinner label="Carregando detalhes" />
        <span>Carregando detalhes…</span>
      </div>
    );
  }

  if (entry.status === 'error' && entry.error) {
    return (
      <div className={styles.detailsError}>
        <InlineError message={messageFor(entry.error)} />
        <Button variant="secondary" onClick={() => onRetry(focus.workItemId)}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const details = entry.result?.details;
  const stale = entry.result?.stale === true;

  return (
    <div className={styles.details}>
      <header className={styles.detailsHeader}>
        <div>
          <p className={styles.detailsEyebrow}>Task em foco</p>
          <h2 className={styles.detailsTitle} title={task?.title}>
            {task?.title ?? `#${focus.workItemId}`}
          </h2>
          <p className={styles.detailsMeta}>
            #{focus.workItemId}
            {task ? ` · ${task.state}` : ''}
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={open.state.status === 'pending'}
          onClick={() => {
            void open.run(focus.workItemId);
          }}
        >
          {open.state.status === 'pending' ? 'Abrindo…' : 'Abrir no Azure DevOps'}
        </Button>
      </header>

      {open.state.status === 'error' ? (
        <InlineError message={messageFor(open.state.error)} />
      ) : null}

      {stale ? (
        <p className={styles.cacheNote}>Conteúdo em cache; atualize quando possível.</p>
      ) : null}

      {details ? (
        <div className={styles.detailsBody}>
          <section aria-labelledby="awa-details-description">
            <h3 id="awa-details-description" className={styles.sectionLabel}>
              Descrição
            </h3>
            <p className={styles.bodyText}>
              {truncate(details.descriptionText) || 'Sem descrição.'}
            </p>
          </section>
          <section aria-labelledby="awa-details-acceptance">
            <h3 id="awa-details-acceptance" className={styles.sectionLabel}>
              Critérios de aceite
            </h3>
            <p className={styles.bodyText}>
              {truncate(details.acceptanceCriteriaText) || 'Sem critérios.'}
            </p>
          </section>
        </div>
      ) : (
        <p className={styles.bodyText}>Não foi possível carregar os detalhes.</p>
      )}
    </div>
  );
}

function truncate(value: string): string {
  return value.length > MAX_RENDER_CHARS ? value.slice(0, MAX_RENDER_CHARS) : value;
}
