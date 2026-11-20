import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles/tokens.css';
import '../shared/styles/base.css';
import './bar.css';
import { BarApp } from './BarApp';

const container = document.getElementById('root');

if (!container) {
  throw new Error('Elemento #root não encontrado.');
}

createRoot(container).render(
  <StrictMode>
    <BarApp />
  </StrictMode>,
);
