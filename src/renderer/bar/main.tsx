import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles/tokens.css';
import '../shared/styles/base.css';
import { ErrorBoundary } from '../shared/error-boundary';
import { BarApp } from './BarApp';

const container = document.getElementById('root');

if (!container) {
  throw new Error('Elemento #root não encontrado.');
}

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <BarApp />
    </ErrorBoundary>
  </StrictMode>,
);
