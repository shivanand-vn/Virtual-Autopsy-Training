import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Shared state and handlers for the temporary-password security reminder
 * shown once per login session across Student and Admin layouts.
 */
export function useTempPasswordNotice() {
  const navigate = useNavigate();
  const { user, tempPasswordNoticeDismissed, dismissTempPasswordNotice } = useAuth();

  const isUsingTempPassword = Boolean(
    user && (user.mustChangePassword || user.isTemporaryPassword)
  );

  // Show at most once per login session while account still uses a temporary password
  const showSecurityModal = isUsingTempPassword && !tempPasswordNoticeDismissed;

  const handleDismiss = () => {
    dismissTempPasswordNotice();
  };

  const handleChangePassword = () => {
    dismissTempPasswordNotice();
    navigate('/change-password');
  };

  return {
    showSecurityModal,
    handleDismiss,
    handleChangePassword,
  };
}
