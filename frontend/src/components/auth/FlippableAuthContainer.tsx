import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RegistrationForm, type RegistrationLoginPrefillState } from './RegistrationForm';
import { LoginForm } from './LoginForm';

export const FlippableAuthContainer: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const isLoginRoute = location.pathname === '/login';
  const [isFlipped, setIsFlipped] = useState<boolean>(isLoginRoute);
  const [pendingLoginState, setPendingLoginState] = useState<RegistrationLoginPrefillState | undefined>(undefined);

  useEffect(() => {
    setIsFlipped(location.pathname === '/login');
    if (location.pathname !== '/login') {
      setPendingLoginState(undefined);
    }
  }, [location.pathname]);

  const handleFlipToLogin = (loginState?: RegistrationLoginPrefillState) => {
    setPendingLoginState(loginState);
    setIsFlipped(true);
    setTimeout(() => {
      navigate('/login', loginState ? { state: loginState } : undefined);
    }, 350);
  };

  const handleFlipToRegister = () => {
    setPendingLoginState(undefined);
    setIsFlipped(false);
    setTimeout(() => {
      navigate('/register');
    }, 350);
  };

  return (
    <div className="perspective-1000 w-full h-full">
      <div
        className={`w-full h-full transition-transform duration-700 ease-in-out transform-style-3d relative ${
          isFlipped ? '[transform:rotateY(180deg)]' : '[transform:rotateY(0deg)]'
        }`}
      >
        {/* Front Face: Registration Form */}
        <div
          className={`w-full h-full backface-hidden ${
            isFlipped ? 'pointer-events-none absolute top-0 left-0 w-full invisible' : 'relative z-10 visible'
          }`}
          style={{
            transform: 'rotateY(0deg)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          <RegistrationForm onFlipToLogin={handleFlipToLogin} />
        </div>

        {/* Back Face: Login Form */}
        <div
          className={`w-full h-full backface-hidden ${
            !isFlipped ? 'pointer-events-none absolute top-0 left-0 w-full invisible' : 'relative z-10 visible'
          }`}
          style={{
            transform: 'rotateY(180deg)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          <LoginForm onFlipToRegister={handleFlipToRegister} registrationState={pendingLoginState} />
        </div>
      </div>
    </div>
  );
};
