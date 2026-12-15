export default function SectionShell({ id, title, activeSection, children, className = '' }) {
  const active = activeSection === id;
  return <div className={`showcase-column ${active ? 'is-current' : ''}`} id={`section-${id}`} hidden={!active}>
    <section className={`app-panel app-panel--${id} ${className}`} aria-label={title}>
      <div className="panel-scroll">{children}</div>
    </section>
  </div>;
}
