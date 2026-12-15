import { Component, type ReactNode } from 'react'

/** Fängt Fehler beim Anzeigen ab: statt einer leeren Seite kommt ein Hinweis mit "Neu laden". */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown) { return { error: String((e as Error)?.message ?? e) } }
  componentDidCatch(e: unknown) { console.error('Stallbuch Fehler:', e) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="centered">
        <div className="card" style={{ maxWidth: 420, margin: '3rem auto', padding: '1.2rem' }}>
          <h2>Die Seite konnte nicht angezeigt werden</h2>
          <p className="muted small">{this.state.error}</p>
          <button className="primary wide" onClick={() => location.reload()}>Neu laden</button>
        </div>
      </div>
    )
  }
}
