/* Shared page header: eyebrow (module name), title, subtitle, optional actions. */

export default function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div className="d-flex justify-content-between align-items-start flex-wrap gap-3">
        <div>
          {eyebrow && <div className="page-header__eyebrow">{eyebrow}</div>}
          <h1>{title}</h1>
          {subtitle && <p className="page-header__subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="d-flex gap-2 flex-shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
