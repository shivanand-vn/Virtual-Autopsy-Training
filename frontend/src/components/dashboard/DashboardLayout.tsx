import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { DashboardHeader } from './DashboardHeader';
import { SecurityNoticeModal } from '../auth/SecurityNoticeModal';
import { useAuth } from '../../context/AuthContext';
import { Sidebar } from './Sidebar';
import { DashboardHeader } from './DashboardHeader';
import { SecurityNoticeModal } from '../auth/SecurityNoticeModal';
import { useTempPasswordNotice } from '../../hooks/useTempPasswordNotice';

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
  const { user, tempPasswordNoticeDismissed, dismissTempPasswordNotice } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isUsingTempPassword = Boolean(
    user && user.role === 'STUDENT' && (user.mustChangePassword || user.isTemporaryPassword)
  );

  // Show at most once per login session while account still uses a temporary password
  const showSecurityModal = isUsingTempPassword && !tempPasswordNoticeDismissed;

  const handleDismissNotice = () => {
    dismissTempPasswordNotice();
  };

  const handleChangePassword = () => {
    dismissTempPasswordNotice();
    navigate('/change-password');
  };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { showSecurityModal, handleSkip, handleRemindLater, handleDoItNow } =
    useTempPasswordNotice();

  return (
    <div className="min-h-screen bg-slate-100/70 font-sans text-slate-800 antialiased">
      <SecurityNoticeModal
        isOpen={showSecurityModal}
        onDismiss={handleDismissNotice}
        onChangePassword={handleChangePassword}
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
      <div className="md:pl-72 print:pl-0 flex flex-col min-h-screen transition-all duration-300">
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
