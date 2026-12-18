import { useCallback, useState } from 'react';
import type { Toast } from './toasts.tsx';

const KEPT = 3;

export function useToasts() {
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const push = useCallback((toast: Toast) => setToasts((list) => [...list.filter((x) => x.id !== toast.id), toast].slice(-KEPT)), []);
  const dismiss = useCallback((id: string) => setToasts((list) => list.filter((x) => x.id !== id)), []);
  return { toasts, push, dismiss };
}
