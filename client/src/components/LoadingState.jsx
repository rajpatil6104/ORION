/* Shared loading state: spinner + message, used while a page fetches data. */

export default function LoadingState({ message = 'Loading…' }) {
  return (
    <div className="orion-loading" role="status" aria-live="polite">
      <div className="spinner-border" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
