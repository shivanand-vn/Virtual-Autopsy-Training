import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const REMIND_DELAY_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Shared state and handlers for the first-login temporary password warning card
 * across Student and Admin layouts.
 */
export function useTempPasswordNotice() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const isUsingTempPassword = Boolean(
    user && (user.mustChangePassword || user.isTemporaryPassword)
  );
  const remindStorageKey = user
    ? `vat_pwd_remind_at_${user.id || user.email.toLowerCase()}`
    : '';

  const [skippedThisView, setSkippedThisView] = useState(false);
  const [remindDueTick, setRemindDueTick] = useState(0);

  useEffect(() => {
    if (!isUsingTempPassword || !remindStorageKey) return;

    let timerId: number | undefined;
    try {
      const remindAt = Number(localStorage.getItem(remindStorageKey) || '0');
      if (remindAt > Date.now()) {
        const remaining = remindAt - Date.now();
        timerId = window.setTimeout(() => {
          try {
            localStorage.removeItem(remindStorageKey);
          } catch {}
          setSkippedThisView(false);
          setRemindDueTick((t) => t + 1);
        }, remaining);
      } else if (remindAt > 0) {
        localStorage.removeItem(remindStorageKey);
      }
    } catch {
      // Ignore storage read error
    }

    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [isUsingTempPassword, remindStorageKey, remindDueTick]);

  const isSnoozed = (() => {
    if (!isUsingTempPassword || !remindStorageKey) return false;
    try {
      const remindAt = Number(localStorage.getItem(remindStorageKey) || '0');
      return remindAt > Date.now();
    } catch {
      return false;
    }
  })();

  const showSecurityModal = isUsingTempPassword && !skippedThisView && !isSnoozed;

  const handleSkip = () => {
    setSkippedThisView(true);
  };

  const handleRemindLater = () => {
    if (remindStorageKey) {
      try {
        localStorage.setItem(remindStorageKey, String(Date.now() + REMIND_DELAY_MS));
      } catch {
        // Ignore storage write error
      }
    }
    setSkippedThisView(true);
    setRemindDueTick((t) => t + 1);
  };

  const handleDoItNow = () => {
    setSkippedThisView(true);
    navigate('/change-password');
  };

  return {
    showSecurityModal,
    handleSkip,
    handleRemindLater,
    handleDoItNow,
  };
}
