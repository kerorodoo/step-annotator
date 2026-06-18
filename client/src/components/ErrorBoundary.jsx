import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('3D Canvas error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex items-center justify-center bg-[var(--bg-viewport-canvas)] text-[var(--text-secondary)] text-xs p-4">
          <div className="text-center">
            <div className="text-[var(--text-danger)] font-bold mb-1">{this.props.t?.error_failed_to_load || 'Failed to load 3D model'}</div>
            <div className="text-[var(--text-muted)]">{this.state.error?.message || 'Unknown error'}</div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
