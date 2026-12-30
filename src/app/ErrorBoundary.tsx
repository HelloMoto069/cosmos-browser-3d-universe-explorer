import { Component, type ReactNode } from 'react';
import { ErrorScreen } from './Screens';

export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  override state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override render() {
    return this.state.message === null ? (
      this.props.children
    ) : (
      <ErrorScreen message={this.state.message} />
    );
  }
}
