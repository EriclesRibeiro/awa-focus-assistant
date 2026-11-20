import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { Button } from './components/button';
import layout from './styles/error-boundary.module.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('Renderer error boundary', error.name, info.componentStack);
    }
  }

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }

    return (
      <main className={layout.fallback}>
        <h1 className={layout.title}>Algo deu errado</h1>
        <p className={layout.text}>
          A interface encontrou um erro. O timer e os dados continuam no processo principal.
        </p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Recarregar
        </Button>
      </main>
    );
  }
}
