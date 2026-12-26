import {
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastProps {
  toast: ToastMessage | null;
}

export function Toast({ toast }: ToastProps) {
  if (!toast) return null;
  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'warning'
        ? AlertTriangle
        : Info;

  return (
    <div
      key={toast.id}
      className={`toast toast--${toast.tone}`}
      role="status"
      aria-live="polite"
    >
      <Icon size={15} strokeWidth={2} />
      <span>{toast.text}</span>
    </div>
  );
}
