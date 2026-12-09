import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';

export type BusyActivityKind = 'upload' | 'delete';

interface BusyTask {
  kind: BusyActivityKind;
  label: string;
}

type PendingAction =
  | { type: 'reload' }
  | { type: 'navigate'; to: string }
  | { type: 'external'; href: string }
  | { type: 'back' }
  | { type: 'callback'; fn: () => void; label?: string };

interface ActivityGuardContextValue {
  hasActiveTask: boolean;
  hasUploading: boolean;
  hasDeleting: boolean;
  activeTasks: Array<{ key: string } & BusyTask>;
  setBusyTask: (key: string, kind: BusyActivityKind, label: string, isActive: boolean) => void;
  confirmIfBusy: (action: () => void, actionLabel?: string) => void;
}

const ActivityGuardContext = createContext<ActivityGuardContextValue | undefined>(undefined);

export const ActivityGuardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [tasksMap, setTasksMap] = useState<Record<string, BusyTask>>({});
  const tasksMapRef = useRef<Record<string, BusyTask>>({});
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const bypassPopstateRef = useRef(false);

  const setBusyTask = useCallback(
    (key: string, kind: BusyActivityKind, label: string, isActive: boolean) => {
      const prev = tasksMapRef.current;
      const existing = prev[key];

      if (!isActive) {
        if (!existing) return;
        const next = { ...prev };
        delete next[key];
        tasksMapRef.current = next;
        setTasksMap(next);
        if (Object.keys(next).length === 0) {
          setPendingAction(null);
        }
        return;
      }

      if (existing && existing.kind === kind && existing.label === label) {
        return;
      }

      const next = { ...prev, [key]: { kind, label } };
      tasksMapRef.current = next;
      setTasksMap(next);
    },
    []
  );

  const activeTasks = useMemo(
    () => Object.entries(tasksMap).map(([key, task]) => ({ key, ...task })),
    [tasksMap]
  );

  const hasActiveTask = activeTasks.length > 0;
  const hasUploading = activeTasks.some((t) => t.kind === 'upload');
  const hasDeleting = activeTasks.some((t) => t.kind === 'delete');

  const confirmIfBusy = useCallback(
    (action: () => void, actionLabel?: string) => {
      if (!hasActiveTask) {
        action();
        return;
      }
      setPendingAction({ type: 'callback', fn: action, label: actionLabel });
    },
    [hasActiveTask]
  );

  // Intercept F5, Ctrl+R, Cmd+R, Ctrl+Shift+R reloads + internal link clicks + browser Back while busy
  useEffect(() => {
    if (!hasActiveTask) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isReloadShortcut =
        e.key === 'F5' ||
        ((e.ctrlKey || e.metaKey) && key === 'r');

      if (isReloadShortcut) {
        e.preventDefault();
        e.stopPropagation();
        setPendingAction({ type: 'reload' });
      }
    };

    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      const anchor = targetEl?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('download') || anchor.getAttribute('target') === '_blank') {
        return;
      }

      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
        return;
      }

      try {
        const resolved = new URL(anchor.href, window.location.href);
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (resolved.origin === window.location.origin) {
          const targetFull = `${resolved.pathname}${resolved.search}`;
          if (targetFull === currentFull) return;
          e.preventDefault();
          e.stopPropagation();
          setPendingAction({ type: 'navigate', to: `${targetFull}${resolved.hash}` });
        } else {
          e.preventDefault();
          e.stopPropagation();
          setPendingAction({ type: 'external', href: resolved.href });
        }
      } catch {
        // Ignore invalid URLs
      }
    };

    const handlePopState = () => {
      if (bypassPopstateRef.current) {
        bypassPopstateRef.current = false;
        return;
      }
      // Keep user on current route and show our custom modal instead of leaving mid-operation
      window.history.pushState(null, '', window.location.href);
      setPendingAction({ type: 'back' });
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('click', handleDocumentClick, true);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('click', handleDocumentClick, true);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [hasActiveTask]);

  const handleProceed = () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;

    if (action.type === 'reload') {
      window.location.reload();
    } else if (action.type === 'navigate') {
      navigate(action.to);
    } else if (action.type === 'external') {
      window.location.href = action.href;
    } else if (action.type === 'back') {
      bypassPopstateRef.current = true;
      window.history.back();
    } else if (action.type === 'callback') {
      action.fn();
    }
  };

  const operationHeading =
    hasUploading && hasDeleting
      ? 'Upload & Deletion in Progress'
      : hasDeleting
      ? 'Deletion in Progress'
      : 'Upload in Progress';

  const proceedLabel =
    pendingAction?.type === 'reload'
      ? 'Reload Anyway'
      : pendingAction?.type === 'callback'
      ? pendingAction.label || 'Leave Anyway'
      : 'Leave Anyway';

  return (
    <ActivityGuardContext.Provider
      value={{
        hasActiveTask,
        hasUploading,
        hasDeleting,
        activeTasks,
        setBusyTask,
        confirmIfBusy,
      }}
    >
      {children}

      {/* Floating Status Indicator while uploading or deleting */}
      {hasActiveTask && !pendingAction && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-40 max-w-xs bg-[#0A192F] text-white px-4 py-2.5 rounded-2xl shadow-xl border border-amber-400/40 flex items-center space-x-2.5 text-xs animate-fade-in"
        >
          <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
          <div className="min-w-0">
            <p className="font-extrabold text-[11px] truncate">{activeTasks[0]?.label || operationHeading}</p>
            <p className="text-[10px] text-slate-300">Do not reload until complete</p>
          </div>
        </div>
      )}

      {/* Custom Warning Modal when user attempts to reload or leave mid-operation */}
      {pendingAction && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                {pendingAction.type === 'reload' ? (
                  <RefreshCw className="w-6 h-6 text-amber-600" />
                ) : (
                  <ShieldAlert className="w-6 h-6 text-amber-600" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-[#0A192F]">
                  {pendingAction.type === 'reload'
                    ? `${operationHeading} — Reload Page?`
                    : `${operationHeading} — Leave Page?`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {pendingAction.type === 'reload'
                    ? 'Reloading the page now will cancel or interrupt the active operation below.'
                    : 'Leaving this page now may cancel or leave the active operation incomplete.'}
                </p>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center space-x-1.5 text-[11px] font-black uppercase tracking-wider text-amber-900">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Active Operation{activeTasks.length > 1 ? 's' : ''}</span>
              </div>
              <ul className="space-y-1.5">
                {activeTasks.map((task) => (
                  <li key={task.key} className="flex items-center space-x-2 text-xs font-bold text-slate-800">
                    <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin shrink-0" />
                    <span className="truncate">{task.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="flex-1 py-2.5 px-4 bg-[#0A192F] hover:bg-slate-800 text-white font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer"
              >
                Stay &amp; Wait
              </button>
              <button
                type="button"
                onClick={handleProceed}
                className="py-2.5 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                {proceedLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ActivityGuardContext.Provider>
  );
};

export function useActivityGuard(): ActivityGuardContextValue {
  const ctx = useContext(ActivityGuardContext);
  if (!ctx) {
    throw new Error('useActivityGuard must be used inside ActivityGuardProvider');
  }
  return ctx;
}

export function useBusyActivity(
  key: string,
  isActive: boolean,
  kind: BusyActivityKind,
  label: string
): void {
  const ctx = useContext(ActivityGuardContext);
  const setBusyTask = ctx?.setBusyTask;

  useEffect(() => {
    if (!setBusyTask) return;
    setBusyTask(key, kind, label, isActive);
  }, [setBusyTask, key, kind, label, isActive]);

  useEffect(() => {
    return () => {
      setBusyTask?.(key, kind, label, false);
    };
  }, [setBusyTask, key, kind, label]);
}
