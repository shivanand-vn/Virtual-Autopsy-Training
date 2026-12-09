import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { DashboardHeader } from './DashboardHeader';
import { SecurityNoticeModal } from '../auth/SecurityNoticeModal';
import { useAuth } from '../../context/AuthContext';

const REMIND_DELAY_MS = 10 * 60 * 1000; // 10 minutes

interface DashboardLayoutProps {
  children?: React.ReactNode;
  headerTitle?: string;
  headerSubtitle?: string;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  children,
  headerTitle,
  headerSubtitle,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isUsingTempPassword = Boolean(
    user && user.role === 'STUDENT' && (user.mustChangePassword || user.isTemporaryPassword)
  );
  const remindStorageKey = user ? `vat_pwd_remind_at_${user.id || user.email.toLowerCase()}` : '';

  const [skippedThisView, setSkippedThisView] = useState(false);
  const [remindDueTick, setRemindDueTick] = useState(0);

  // Schedule 10-minute re-prompt whenever "Remind Me Later" was selected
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
    // Dismisses only the current view so future reloads/logins/visits warn again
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

  return (
    <div className="min-h-screen bg-slate-100/70 font-sans text-slate-800 antialiased">
      <SecurityNoticeModal
        isOpen={showSecurityModal}
        onSkip={handleSkip}
        onRemindLater={handleRemindLater}
        onDoItNow={handleDoItNow}
      />

      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Left Navigation Sidebar */}
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      {/* Main Content Area */}
      <div className="md:pl-72 flex flex-col min-h-screen transition-all duration-300">
        {/* Top Bar Header */}
        <DashboardHeader
          onMenuToggle={() => setSidebarOpen(!sidebarOpen)}
          title={headerTitle}
          subtitle={headerSubtitle}
        />

        {/* Page Content Container */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
