import React, { createContext, useContext, useState, ReactNode } from 'react';
import type { RegistrationFormData } from '../types/auth';
import { api, sanitizeErrorMessage } from '../lib/api';

export interface DemoCredential {
  email: string;
  temporaryPassword: string;
}

export interface SelectedCourseInfo {
  id: string;
  title: string;
  fee: number;
  currency?: string;
}

export interface RegistrationCompletionResult {
  ok: boolean;
  error?: string;
  credentials?: DemoCredential;
}

interface RegistrationFlowContextType {
  step: 1 | 2;
  setStep: (step: 1 | 2) => void;
  registrationData: RegistrationFormData;
  updateRegistrationData: (data: Partial<RegistrationFormData>) => void;
  demoCredential: DemoCredential | null;
  isCompletingRegistration: boolean;
  saveStep1AndContinue: (data: RegistrationFormData) => void;
  completeRegistrationWithOtp: (confirmedEmail: string) => Promise<RegistrationCompletionResult>;
  resetFlow: () => void;
}

const initialRegistrationData: RegistrationFormData = {
  fullName: '',
  email: '',
  country: '',
  countryCode: '+44',
  countryIso: 'GB',
  regNumber: '',
  phoneNumber: '',
  qualification: '',
  qualificationOther: '',
  organization: '',
  cvFile: null,
  consent: false,
  marketingConsent: false,
};

export const normalizeCourseFee = (rawFee: any): number => {
  const parsed = Number(rawFee);
  if (!parsed || parsed === 499) {
    return 750;
  }
  return parsed;
};

const RegistrationFlowContext = createContext<RegistrationFlowContextType | undefined>(undefined);

const LOCAL_STORAGE_REG_KEY = 'virtual_autopsy_registration_email';
const SESSION_STORAGE_DRAFT_KEY = 'vat_registration_draft';
const SESSION_STORAGE_CV_KEY = 'vat_registration_cv_b64';
const SESSION_STORAGE_STEP_KEY = 'vat_registration_step';

function dataUrlToFile(dataUrl: string, filename: string): File | null {
  try {
    const arr = dataUrl.split(',');
    const mime = arr[0].match(/:(.*?);/)?.[1] || 'application/pdf';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: mime });
  } catch (e) {
    console.error('Failed to reconstruct file from DataURL:', e);
    return null;
  }
}

export const RegistrationFlowProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [step, setStepState] = useState<1 | 2>(() => {
    try {
      const savedStep = sessionStorage.getItem(SESSION_STORAGE_STEP_KEY);
      if (savedStep === '2') {
        return 2;
      }
    } catch (e) {
      console.error(e);
    }
    return 1;
  });

  const setStep = (newStep: 1 | 2) => {
    setStepState(newStep);
    try {
      sessionStorage.setItem(SESSION_STORAGE_STEP_KEY, String(newStep));
    } catch (e) {
      console.error(e);
    }
  };

  const [registrationData, setRegistrationData] = useState<RegistrationFormData>(() => {
    let base = { ...initialRegistrationData };
    try {
      const draftJson = sessionStorage.getItem(SESSION_STORAGE_DRAFT_KEY);
      if (draftJson) {
        const parsed = JSON.parse(draftJson);
        base = { ...base, ...parsed };
      }
      const cvJson = sessionStorage.getItem(SESSION_STORAGE_CV_KEY);
      if (cvJson) {
        const parsedCv = JSON.parse(cvJson);
        if (parsedCv?.dataUrl && parsedCv?.name) {
          const file = dataUrlToFile(parsedCv.dataUrl, parsedCv.name);
          if (file) base.cvFile = file;
        }
      }
      const savedEmail = localStorage.getItem(LOCAL_STORAGE_REG_KEY);
      if (savedEmail && !base.email) {
        base.email = savedEmail;
      }
    } catch (e) {
      console.error('Failed restoring registration draft:', e);
    }
    return base;
  });

  const [demoCredential, setDemoCredential] = useState<DemoCredential | null>(null);
  const [isCompletingRegistration, setIsCompletingRegistration] = useState(false);

  const updateRegistrationData = (data: Partial<RegistrationFormData>) => {
    setRegistrationData((prev) => {
      const updated = { ...prev, ...data };
      if (updated.email) {
        try {
          localStorage.setItem(LOCAL_STORAGE_REG_KEY, updated.email.trim());
        } catch (e) {
          console.error(e);
        }
      }
      try {
        const { cvFile, ...textualFields } = updated;
        sessionStorage.setItem(SESSION_STORAGE_DRAFT_KEY, JSON.stringify(textualFields));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
  };

  const saveStep1AndContinue = (data: RegistrationFormData) => {
    setRegistrationData(data);
    setDemoCredential(null);
    try {
      if (data.email) {
        localStorage.setItem(LOCAL_STORAGE_REG_KEY, data.email.trim());
      }
      const { cvFile, ...textualFields } = data;
      sessionStorage.setItem(SESSION_STORAGE_DRAFT_KEY, JSON.stringify(textualFields));

      if (cvFile && cvFile.size <= 4.5 * 1024 * 1024) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            sessionStorage.setItem(
              SESSION_STORAGE_CV_KEY,
              JSON.stringify({ name: cvFile.name, dataUrl: reader.result })
            );
          } catch (e) {
            console.warn('Could not cache CV in sessionStorage (exceeds quota)', e);
          }
        };
        reader.readAsDataURL(cvFile);
      }
    } catch (e) {
      console.error(e);
    }
    setStep(2);
  };

  const completeRegistrationWithOtp = async (confirmedEmail: string): Promise<RegistrationCompletionResult> => {
    const regEmail = (registrationData.email || localStorage.getItem(LOCAL_STORAGE_REG_KEY) || '').trim();
    const enteredEmail = (confirmedEmail || '').trim();

    if (regEmail && enteredEmail && regEmail.toLowerCase() !== enteredEmail.toLowerCase()) {
      return { ok: false, error: 'Please use the same email address entered in Personal Details.' };
    }

    const finalEmail = enteredEmail || regEmail;
    if (!finalEmail) {
      return { ok: false, error: 'A verified email address is required.' };
    }

    setIsCompletingRegistration(true);
    try {
      const formData = new FormData();
      formData.append('fullName', registrationData.fullName.trim() || 'Medical Candidate');
      formData.append('email', finalEmail);
      formData.append('country', registrationData.country || '');
      formData.append('countryIso', registrationData.countryIso || '');
      formData.append('regNumber', registrationData.regNumber || '');
      formData.append('countryCode', registrationData.countryCode || '+44');
      formData.append('phoneNumber', registrationData.phoneNumber || '');
      formData.append('qualification', registrationData.qualification || 'Medical Practitioner');
      formData.append('professionalRole', registrationData.professionalRole || 'Forensic Pathology Fellow');
      formData.append('organization', registrationData.organization || 'Medical Institution');
      formData.append('marketingConsent', String(registrationData.marketingConsent || false));

      if (registrationData.cvFile) {
        formData.append('cvFile', registrationData.cvFile);
      }

      const response = await api.post('/auth/complete-registration', formData);
      const { credentials } = response.data;

      if (credentials?.email) {
        try {
          localStorage.setItem(`vat_temp_pwd_${credentials.email.toLowerCase().trim()}`, 'true');
        } catch (e) {
          console.error('Failed to store temp password flag', e);
        }
      }

      const creds: DemoCredential = {
        email: credentials.email,
        temporaryPassword: credentials.temporaryPassword,
      };
      setDemoCredential(creds);
      return { ok: true, credentials: creds };
    } catch (err: any) {
      const errMsg = sanitizeErrorMessage(err?.message, 'Registration failed. Please verify your email and try again.');
      return { ok: false, error: errMsg };
    } finally {
      setIsCompletingRegistration(false);
    }
  };

  const resetFlow = () => {
    setStep(1);
    try {
      localStorage.removeItem(LOCAL_STORAGE_REG_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_DRAFT_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_CV_KEY);
      sessionStorage.removeItem('vat_selected_course');
      sessionStorage.removeItem('vat_selected_courses');
      sessionStorage.removeItem(SESSION_STORAGE_STEP_KEY);
    } catch (e) {
      console.error(e);
    }
    setRegistrationData(initialRegistrationData);
    setDemoCredential(null);
  };

  return (
    <RegistrationFlowContext.Provider
      value={{
        step,
        setStep,
        registrationData,
        updateRegistrationData,
        demoCredential,
        isCompletingRegistration,
        saveStep1AndContinue,
        completeRegistrationWithOtp,
        resetFlow,
      }}
    >
      {children}
    </RegistrationFlowContext.Provider>
  );
};

export const useRegistrationFlow = () => {
  const context = useContext(RegistrationFlowContext);
  if (!context) {
    throw new Error('useRegistrationFlow must be used within a RegistrationFlowProvider');
  }
  return context;
};
