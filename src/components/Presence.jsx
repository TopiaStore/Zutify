import { useEffect, useRef, useState } from 'react';

// Exit transitions without remounting the global audio provider or losing a
// closing dialog's track/props. A quick reopen cancels the pending unmount.
export default function Presence({ show, children }) {
  const [present, setPresent] = useState(show);
  const content = useRef(children);
  if (show) content.current = children;
  useEffect(() => {
    if (show) { setPresent(true); return undefined; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setPresent(false), reduced ? 0 : 180);
    return () => window.clearTimeout(timer);
  }, [show]);
  if (!show && !present) return null;
  return <div className="presence" data-presence={show ? 'open' : 'closing'}>{content.current}</div>;
}
