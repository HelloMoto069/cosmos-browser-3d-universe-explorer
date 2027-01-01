import { Component, type ReactNode } from 'react';
import type { Failure } from '../ui/store';
import { ErrorScreen } from './Screens';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failure: Failure | null }> {
  override state = { failure: null };

  static getDerivedStateFromError(error: unknown): { failure: Failure } {
    return { failure: describe(error) };
  }

  override render() {
    return this.state.failure === null ? this.props.children : <ErrorScreen failure={this.state.failure} />;
  }
}

export const describe = (error: unknown): Failure => ({
  message: 'Something went wrong in the app itself. Reloading usually helps.',
  detail: error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error),
});
