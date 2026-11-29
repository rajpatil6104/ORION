/* Shared empty state for lists, tables and panels with no data yet. */

export default function EmptyState({ icon = '○', title, hint, children }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon" aria-hidden="true">{icon}</div>
      <div className="empty-state__title">{title}</div>
      {hint && <p className="mb-0 small">{hint}</p>}
      {children}
    </div>
  );
}
