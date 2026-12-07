import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const KEYS = ['storyforge.project.v1', 'storyforge.providers.v1', 'storyforge.spend.v1'];

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[StoryForge]', error); }
  reset = () => {
    try { KEYS.forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
    location.reload();
  };
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', background: '#0b0c0f', color: '#e7e5e4', font: '14px system-ui', padding: 32 }}>
        <h1 style={{ fontSize: 20, marginBottom: 12 }}>StoryForge hit an error</h1>
        <pre style={{ whiteSpace: 'pre-wrap', color: '#f87171', marginBottom: 16 }}>{String(this.state.error.message)}</pre>
        <button onClick={this.reset} style={{ background: '#f59e0b', color: '#111', border: 0, borderRadius: 8, padding: '10px 16px', fontWeight: 600, cursor: 'pointer' }}>
          Reset saved project &amp; reload
        </button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
