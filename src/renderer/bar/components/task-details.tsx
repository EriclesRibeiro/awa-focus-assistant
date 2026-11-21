import type { IpcResult } from '@shared/contracts/ipc';
import type { WorkItemDetails } from '@shared/domain/ado';
import type { FocusSnapshot } from '@shared/domain/focus';
import { Button } from '../../shared/components/button';
import { InlineError } from '../../shared/components/inline-error';
import { Spinner } from '../../shared/components/spinner';
import type { DetailsEntry } from '../../shared/stores/bar-store';
import type { TickStore } from '../../shared/stores/tick-store';
import { formatDuration } from '../../shared/format/duration';
import { messageFor } from '../../shared/format/errors';
import { useCommand } from '../../shared/hooks/use-command';
import { useTick } from '../../shared/hooks/use-stores';
import { EmptyState } from './empty-state';
import styles from '../styles/bar.module.css';

const MAX_RENDER_CHARS = 64_000;

export interface TaskDetailsProps {
  focus: FocusSnapshot['focus'];
  entry: DetailsEntry | undefined;
  ticks: TickStore;
  onOpenWorkItem: (workItemId: number) => Promise<IpcResult<unknown>>;
  onRetry: (workItemId: number) => void;
  onCollapse: () => void;
}

export function TaskDetails({
  focus,
  entry,
  ticks,
  onOpenWorkItem,
  onRetry,
  onCollapse,
}: TaskDetailsProps) {
  const open = useCommand(onOpenWorkItem);
  const tick = useTick(ticks);

  if (!focus) {
    return (
      <EmptyState
        title="Nenhuma task em foco"
        description="Selecione uma task na aba Tasks para ver os detalhes."
      />
    );
  }

  const elapsedMs = tick?.sessionId === focus.sessionId ? tick.elapsedMs : focus.elapsedMs;
  const totalMs = tick?.sessionId === focus.sessionId ? tick.totalMs : focus.totalMs;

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
      {stale ? (
        <p className={styles.cacheNote}>Conteúdo em cache; atualize quando possível.</p>
      ) : null}

      {details ? (
        <>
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
            <CriteriaList details={details} />
          </section>
        </>
      ) : (
        <p className={styles.bodyText}>Não foi possível carregar os detalhes.</p>
      )}

      <p className={styles.detailsSession}>
        Sessão atual {formatDuration(elapsedMs)} · Total {formatDuration(totalMs)}
      </p>

      <div className={styles.detailsActions}>
        <Button
          variant="primary"
          disabled={open.state.status === 'pending'}
          onClick={() => {
            void open.run(focus.workItemId);
          }}
        >
          {open.state.status === 'pending' ? 'Abrindo…' : 'Abrir no Azure DevOps'}
        </Button>
        <Button variant="ghost" onClick={onCollapse}>
          Recolher
        </Button>
      </div>

      {open.state.status === 'error' ? (
        <InlineError message={messageFor(open.state.error)} />
      ) : null}
    </div>
  );
}

function CriteriaList({ details }: { details: WorkItemDetails }) {
  const lines = details.acceptanceCriteriaText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return <p className={styles.bodyText}>Sem critérios.</p>;
  }

  return (
    <ul className={styles.criteriaList}>
      {lines.map((line, index) => (
        <li key={`${index}-${line}`}>{truncate(line)}</li>
      ))}
    </ul>
  );
}

function truncate(value: string): string {
  return value.length > MAX_RENDER_CHARS ? value.slice(0, MAX_RENDER_CHARS) : value;
}
