import { Check, Info } from 'lucide-react';

export default function Toast({ message, onDismiss }) {
  if (!message) return null;
  return <div className="toast" role="status"><span className="toast__icon"><Info size={16} /></span><span>{message}</span><button type="button" onClick={onDismiss} aria-label="Dismiss notification"><Check size={16} /></button></div>;
}
