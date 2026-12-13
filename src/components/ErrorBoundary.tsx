import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Campus Verse ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen w-full bg-dark-surface text-dark-on-surface flex items-center justify-center p-gutter-lg">
          <div className="max-w-md w-full rounded-xl bg-dark-surface-container border border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md shadow-2xl">
            <h1 className="font-headline text-title-lg text-dark-on-surface">
              Unable to sync with campus database
            </h1>
            <p className="font-body text-body-md text-dark-on-surface-variant break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-dark-primary text-dark-on-primary px-gutter-lg py-gutter-sm font-label text-label-md hover:bg-dark-primary-container transition-colors cursor-pointer"
            >
              Reload Campus Verse
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
