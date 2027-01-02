import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { api, getAuthToken, setAuthToken, clearAuthToken, getStoredUser, setStoredUser } from '../lib/api';
import { VatAnimatedLogo, VatLogoMode } from '../components/common/VatAnimatedLogo';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'STUDENT' | 'PENDING_APPROVAL';
  avatar?: string;
  title?: string;
  organization?: string;
  mustChangePassword?: boolean;
  isTemporaryPassword?: boolean;
}

export interface AuthOverlayState {
  show: boolean;
  mode?: VatLogoMode;
  title?: string;
  subtitle?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAdmin: boolean;
  isStudent: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateUser: (updatedFields: Partial<User>) => void;
  completeInitialPasswordChange: (newToken: string, updatedFields?: Partial<User>) => void;
  tempPasswordNoticeDismissed: boolean;
  dismissTempPasswordNotice: () => void;
  uploadAvatar: (file: File) => Promise<string>;
  removeAvatar: () => Promise<void>;
  updateProfile: (profileData: { fullName?: string; organization?: string; title?: string }) => Promise<User>;
  authOverlay: AuthOverlayState | null;
  setAuthOverlay: React.Dispatch<React.SetStateAction<AuthOverlayState | null>>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getSessionDismissKey = (userId?: string | null, email?: string | null): string =>
  `vat_temp_pwd_notice_dismissed_${userId || (email ? email.toLowerCase().trim() : 'active')}`;

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const initialUser = getStoredUser();
  const initialToken = getAuthToken();
  const [user, setUser] = useState<User | null>(initialUser);
  const [token, setToken] = useState<string | null>(initialToken);
  // If valid credentials already exist in localStorage, do not block the UI with full-screen spinner
  const [isLoading, setIsLoading] = useState<boolean>(!initialUser && !!initialToken);
  const [authOverlay, setAuthOverlay] = useState<AuthOverlayState | null>(null);
  const [tempPasswordNoticeDismissed, setTempPasswordNoticeDismissed] = useState<boolean>(() => {
    if (!initialUser || !initialToken) return false;
    try {
      return sessionStorage.getItem(getSessionDismissKey(initialUser.id, initialUser.email)) === 'true';
    } catch {
      return false;
    }
  });

  const isAdmin = user?.role === 'ADMIN';
  const isStudent = user?.role === 'STUDENT';

  // Authoritative backend temporary-password check (mustChangePassword persisted in database)
  const checkIsTempPassword = (_userEmail: string, isTempProp?: boolean, mustChangeProp?: boolean): boolean => {
    return Boolean(mustChangeProp || isTempProp);
  };

  const dismissTempPasswordNotice = () => {
    setTempPasswordNoticeDismissed(true);
    try {
      const current = user || getStoredUser();
      if (current) {
        sessionStorage.setItem(getSessionDismissKey(current.id, current.email), 'true');
      }
    } catch {
      // Ignore storage write error
    }
  };

  const refreshUser = async () => {
    const currentToken = getAuthToken();
    if (!currentToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const res = await api.get('/auth/me');
      if (res.data?.user) {
        const fetchedUser = res.data.user;
        const isTemp = checkIsTempPassword(fetchedUser.email, fetchedUser.isTemporaryPassword, fetchedUser.mustChangePassword);
        const updatedUser: User = {
          ...fetchedUser,
          mustChangePassword: isTemp,
          isTemporaryPassword: isTemp,
        };
        setUser(updatedUser);
        setStoredUser(updatedUser);
        try {
          if (sessionStorage.getItem(getSessionDismissKey(updatedUser.id, updatedUser.email)) === 'true') {
            setTempPasswordNoticeDismissed(true);
          }
        } catch {
          // Ignore storage read error
        }
      }
    } catch (err: any) {
      // Only clear credentials if backend explicitly rejected with 401 or 403
      if (err?.status === 401 || err?.status === 403) {
        clearAuthToken();
        setUser(null);
        setToken(null);
        setTempPasswordNoticeDismissed(false);
      } else {
        console.warn('Could not verify session with /auth/me, keeping local session:', err?.message || err);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const isPaymentReturn =
      typeof window !== 'undefined' &&
      window.location.pathname.startsWith('/payment/success') &&
      Boolean(initialUser && initialToken);

    const verifyTimer = isPaymentReturn
      ? window.setTimeout(() => {
          refreshUser();
        }, 1200)
      : undefined;

    if (!isPaymentReturn) {
      refreshUser();
    }

    const handleLogoutEvent = () => {
      setUser(null);
      setToken(null);
      setTempPasswordNoticeDismissed(false);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'vat_auth_token' && !e.newValue) {
        setUser(null);
        setToken(null);
        setTempPasswordNoticeDismissed(false);
      }
    };

    window.addEventListener('auth-logout', handleLogoutEvent);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      if (verifyTimer) window.clearTimeout(verifyTimer);
      window.removeEventListener('auth-logout', handleLogoutEvent);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const login = async (email: string, password: string): Promise<User> => {
    setAuthOverlay({
      show: true,
      mode: 'scanner',
      title: 'Verifying user...',
    });
    const startTime = Date.now();
    try {
      const res = await api.post('/auth/login', { email, password });
      const { user: loggedInUser, token: authToken } = res.data;

      const isTemp = checkIsTempPassword(loggedInUser?.email || email, loggedInUser?.isTemporaryPassword, loggedInUser?.mustChangePassword);
      const updatedUser: User = {
        ...loggedInUser,
        mustChangePassword: isTemp,
        isTemporaryPassword: isTemp,
      };

      // Start a fresh session notice state on every new login
      try {
        sessionStorage.removeItem(getSessionDismissKey(updatedUser.id, updatedUser.email));
      } catch {
        // Ignore storage error
      }
      setTempPasswordNoticeDismissed(false);

      setUser(updatedUser);
      setToken(authToken);
      setAuthToken(authToken);
      setStoredUser(updatedUser);
      window.dispatchEvent(new Event('auth-login'));

      const elapsed = Date.now() - startTime;
      if (elapsed < 650) {
        await new Promise((r) => setTimeout(r, 650 - elapsed));
      }

      return updatedUser;
    } finally {
      setTimeout(() => {
        setAuthOverlay(null);
      }, 200);
    }
  };

  const logout = async () => {
    const loggedOutUserId = user?.id;
    setAuthOverlay({
      show: true,
      mode: 'orbit',
      title: 'Signing out...',
    });
    const startTime = Date.now();
    try {
      await api.post('/auth/logout');
    } catch (e) {
      console.warn('Logout API error:', e);
    } finally {
      if (loggedOutUserId) {
        localStorage.removeItem(`vat_pwd_remind_at_${loggedOutUserId}`);
      }
      clearAuthToken();
      setUser(null);
      setToken(null);
      setTempPasswordNoticeDismissed(false);

      const elapsed = Date.now() - startTime;
      if (elapsed < 600) {
        await new Promise((r) => setTimeout(r, 600 - elapsed));
      }

      setTimeout(() => {
        setAuthOverlay(null);
      }, 200);
    }
  };

  const updateUser = (updatedFields: Partial<User>) => {
    setUser((prev) => {
      if (!prev) return null;
      const merged = { ...prev, ...updatedFields };
      setStoredUser(merged);
      return merged;
    });
  };

  const completeInitialPasswordChange = (newToken: string, updatedFields?: Partial<User>) => {
    setToken(newToken);
    setAuthToken(newToken);
    setUser((prev) => {
      if (!prev) return null;
      const merged: User = {
        ...prev,
        ...updatedFields,
        mustChangePassword: false,
        isTemporaryPassword: false,
      };
      setStoredUser(merged);
      try {
        const cleanEmail = merged.email.toLowerCase().trim();
        localStorage.removeItem(`vat_temp_pwd_${cleanEmail}`);
        localStorage.removeItem(`vat_pwd_remind_at_${merged.id}`);
        sessionStorage.removeItem(`vat_security_notice_dismissed_${cleanEmail}`);
      } catch {
        // Ignore storage cleanup error
      }
      return merged;
    });
    setTempPasswordNoticeDismissed(true);
  };

  const uploadAvatar = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('avatar', file);

    const res = await api.upload('/auth/avatar', formData);
    const { user: updatedUser, avatarUrl } = res.data;

    setUser((prev) => {
      const merged = { ...(prev || {}), ...updatedUser } as User;
      setStoredUser(merged);
      return merged;
    });
    return avatarUrl;
  };

  const removeAvatar = async (): Promise<void> => {
    const res = await api.delete('/auth/avatar');
    const { user: updatedUser } = res.data;

    setUser((prev) => {
      const merged = { ...(prev || {}), ...updatedUser } as User;
      setStoredUser(merged);
      return merged;
    });
  };

  const updateProfile = async (profileData: {
    fullName?: string;
    organization?: string;
    title?: string;
  }): Promise<User> => {
    const res = await api.put('/auth/profile', profileData);
    const { user: updatedUser } = res.data;

    let finalUser = updatedUser as User;
    setUser((prev) => {
      finalUser = { ...(prev || {}), ...updatedUser } as User;
      setStoredUser(finalUser);
      return finalUser;
    });
    return finalUser;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAdmin,
        isStudent,
        login,
        logout,
        refreshUser,
        updateUser,
        completeInitialPasswordChange,
        tempPasswordNoticeDismissed,
        dismissTempPasswordNotice,
        uploadAvatar,
        removeAvatar,
        updateProfile,
        authOverlay,
        setAuthOverlay,
      }}
    >
      {/* Global Session & Action Overlay */}
      {authOverlay?.show && (
        <div className="fixed inset-0 z-[9999] bg-[#050c17]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-200">
          <VatAnimatedLogo
            mode={authOverlay.mode || 'scanner'}
            size="lg"
            showLabel={true}
            labelTitle={authOverlay.title}
            labelSubtitle={authOverlay.subtitle}
            priority={true}
          />
        </div>
      )}

      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
