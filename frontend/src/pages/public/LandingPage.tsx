import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Globe,
  BookOpen,
  CheckCircle,
  Clock,
  Award,
  FileText,
  ArrowRight,
  Laptop,
  Loader2,
  RefreshCw,
  AlertCircle,
  Mail
} from 'lucide-react';
import { TeamNamesSlider } from '../../components/common/TeamNamesSlider';
import { useCourse } from '../../context/CourseContext';
import { useAuth } from '../../context/AuthContext';
import { getAuthToken, getStoredUser } from '../../lib/api';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    publicCourses,
    isPublicLoading,
    publicCoursesError,
    refreshCourses,
  } = useCourse();
  const { user, token } = useAuth();

  const handleSignInClick = () => {
    // Check synchronous storage and live state to guarantee instant redirection
    const currentStoredUser = getStoredUser();
    const currentStoredToken = getAuthToken();
    const currentUser = user || currentStoredUser;
    const currentToken = token || currentStoredToken;

    if (currentUser && currentToken) {
      if (currentUser.role === 'ADMIN') {
        navigate('/admin/dashboard');
      } else {
        navigate('/dashboard');
      }
    } else {
      navigate('/login');
    }
  };

  const [isScrolled, setIsScrolled] = useState(false);

  // Handle scroll detection for glassmorphism fixed navbar
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 20) {
        setIsScrolled(true);
      } else {
        setIsScrolled(false);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Ensure public courses are proactively fetched once on mount if not yet loaded
  const hasRequestedInitialFetch = useRef(false);
  useEffect(() => {
    if (!hasRequestedInitialFetch.current && publicCourses.length === 0 && !isPublicLoading && !publicCoursesError) {
      hasRequestedInitialFetch.current = true;
      refreshCourses();
    }
  }, [publicCourses.length, isPublicLoading, publicCoursesError, refreshCourses]);

  const isCoursesLoading = isPublicLoading;

  // Published public courses sorted by admin order or latest first
  const eligibleCourses = publicCourses.filter(
    (c) => c.status === 'published' && c.isPublishedOnLanding !== false
  );

  const landingCourses = eligibleCourses
    .slice()
    .sort((a, b) => {
      const orderA = a.order !== undefined ? a.order : 1;
      const orderB = b.order !== undefined ? b.order : 1;
      if (orderA !== orderB) return orderA - orderB;
      return new Date(b.createdAt || '').getTime() - new Date(a.createdAt || '').getTime();
    });

  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const activeLandingCourse =
    landingCourses.find((c) => c.id === selectedCourseId) ||
    landingCourses[0] ||
    null;

  // Smooth scroll handler
  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-800 font-sans selection:bg-amber-400 selection:text-slate-950 overflow-x-hidden">

      {/* HEADER / NAVIGATION BAR (Fixed Position with Curved Gold/Navy Brand Trim) */}
      <header
        className={`fixed top-0 left-0 right-0 z-50 w-full overflow-hidden border-b-2 border-[#F5A623] transition-all duration-300 ${isScrolled
          ? 'bg-white/85 backdrop-blur-xl shadow-lg shadow-slate-900/5 py-0.5'
          : 'bg-white/95 backdrop-blur-sm shadow-xs py-1'
          }`}
      >
        {/* Bottom-left curved navy & gold corner swoosh */}
        <svg
          aria-hidden="true"
          viewBox="0 0 360 28"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 h-3 sm:h-5 w-28 sm:w-72 pointer-events-none select-none z-0"
        >
          <path d="M0,11 C88,12 168,24 275,28 L0,28 Z" fill="#FDB813" />
          <path d="M0,16 C75,18 148,26 225,28 L0,28 Z" fill="#091D48" />
        </svg>

        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-[72px] sm:h-[88px] flex items-center justify-between gap-2 relative z-10 transition-all duration-300">

          {/* Official Brand Logo + Vertical Hairline */}
          <div className="flex items-center min-w-0 shrink">
            <Link to="/" className="flex items-center group transition-transform duration-200 hover:scale-[1.02]">
              <img
                src="/logo.png"
                alt="Virtual Autopsy Global Solutions"
                className={`w-auto object-contain transition-all duration-300 ${isScrolled ? 'h-10 sm:h-14 py-0.5' : 'h-12 sm:h-[72px] py-1'
                  }`}
              />
            </Link>
            <div className="hidden sm:block h-8 w-px bg-slate-300/80 ml-5" aria-hidden="true" />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center space-x-2 sm:space-x-4 shrink-0">
            <button
              onClick={handleSignInClick}
              className="whitespace-nowrap text-xs sm:text-sm font-semibold text-slate-700 hover:text-[#0A192F] transition-colors cursor-pointer px-2 sm:px-2.5 py-1.5"
            >
              Sign In
            </button>

            <button
              onClick={() => navigate(activeLandingCourse?.id ? `/register?courseId=${activeLandingCourse.id}` : '/register')}
              className="whitespace-nowrap px-3.5 sm:px-6 py-2 sm:py-2.5 text-xs sm:text-sm font-extrabold text-[#0A192F] bg-gradient-to-r from-[#FDB813] to-[#F5A623] hover:from-[#F5A623] hover:to-[#E0951C] rounded-full shadow-xs transition-all cursor-pointer inline-flex items-center space-x-1.5"
            >
              <span>Enroll Now</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </header>

      {/* HERO SECTION */}
      <section id="hero" className="relative pt-24 pb-12 sm:pt-36 sm:pb-20 bg-gradient-to-b from-[#FFFDF9] via-[#F8F9FC] to-[#F8F9FC] border-b border-slate-200/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">

            {/* Left Hero Text & CTA Column */}
            <div className="lg:col-span-6 space-y-5 text-left">

              <div className="inline-flex items-center space-x-2 bg-amber-100/90 border border-amber-300/80 text-amber-950 px-3 py-1 rounded-full text-[11px] font-bold">
                <span className="w-2 h-2 rounded-full bg-amber-600 inline-block" />
                <span className="uppercase tracking-wider">PROFESSIONAL ONLINE TRAINING</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-5xl font-black text-[#0A192F] tracking-tight leading-tight">
                Virtual Autopsy <br />
                <span className="text-[#A76900] font-black">
                  Online Training
                </span>
              </h1>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl font-normal">
                Advanced training in Postmortem Computed Tomography (PMCT), virtual autopsy techniques, forensic imaging, and modern postmortem investigation.
              </p>

              {/* CTAs */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <button
                  onClick={() => navigate(activeLandingCourse?.id ? `/register?courseId=${activeLandingCourse.id}` : '/register')}
                  className="px-6 py-3 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-extrabold text-xs rounded-lg shadow-xs transition-all cursor-pointer inline-flex items-center justify-center space-x-2"
                >
                  <BookOpen className="w-4 h-4 text-slate-950" />
                  <span>Enroll Now</span>
                </button>

                <button
                  onClick={() => scrollToSection('courses')}
                  className="px-6 py-3 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 font-bold text-xs rounded-lg shadow-xs transition-all cursor-pointer inline-flex items-center justify-center space-x-2"
                >
                  <BookOpen className="w-4 h-4 text-slate-500" />
                  <span>Explore Courses</span>
                </button>
              </div>

              {/* Stats Row */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-5 sm:pt-6 border-t border-slate-200/80 text-xs">
                <div>
                  <div className="font-extrabold text-[#0A192F] text-sm">100% Online</div>
                  <div className="text-[11px] text-slate-500 font-medium">Self-Paced Modules</div>
                </div>
                <div>
                  <div className="font-extrabold text-amber-800 text-sm">Standardized</div>
                  <div className="text-[11px] text-slate-500 font-medium">Clinical PMCT Protocols</div>
                </div>
                <div>
                  <div className="font-extrabold text-[#0A192F] text-sm">Verifiable</div>
                  <div className="text-[11px] text-slate-500 font-medium">Postmortem Credential</div>
                </div>
              </div>

            </div>

            {/* Right Hero Visual Column */}
            <div className="lg:col-span-6">
              <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-2xl bg-slate-950 ring-1 ring-slate-900/10">
                <div className="relative h-72 sm:h-96 lg:h-[440px] overflow-hidden bg-slate-950">
                  <video
                    src="/autopsy.mp4"
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* MAIN LANDING CONTENT GRID */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

          {/* LEFT COLUMN: INTRODUCTION TO VIRTUAL AUTOPSY */}
          <div className="lg:col-span-5 xl:col-span-5 space-y-6 lg:sticky lg:top-28 text-left">
            <section id="about" className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/80 shadow-xs space-y-5">
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#A76900]">
                  FOUNDATIONAL OVERVIEW
                </span>
                <h2 className="text-2xl sm:text-3xl font-black text-[#0A192F] tracking-tight">
                  Introduction to Virtual Autopsy
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
                  An introduction to Post-Mortem CT (PMCT), covering its principles, forensic applications, benefits, limitations, and role alongside conventional autopsy. This course is constructed by forensic imaging authorities to modernize non-invasive investigation methodologies across legal and clinical spheres.
                </p>
              </div>

              {/* Feature Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
                <div className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/60 text-center space-y-1">
                  <Laptop className="w-4 h-4 text-slate-700 mx-auto" />
                  <span className="block text-[11px] font-bold text-slate-800">Online Learning</span>
                </div>

                <div className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/60 text-center space-y-1">
                  <Clock className="w-4 h-4 text-slate-700 mx-auto" />
                  <span className="block text-[11px] font-bold text-slate-800">Self-Paced</span>
                </div>

                <div className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/60 text-center space-y-1">
                  <FileText className="w-4 h-4 text-slate-700 mx-auto" />
                  <span className="block text-[11px] font-bold text-slate-800">Video & Docs</span>
                </div>

                <div className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/60 text-center space-y-1">
                  <CheckCircle className="w-4 h-4 text-slate-700 mx-auto" />
                  <span className="block text-[11px] font-bold text-slate-800">Assessments</span>
                </div>

                <div className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/60 text-center col-span-2 sm:col-span-1 space-y-1">
                  <Award className="w-4 h-4 text-slate-700 mx-auto" />
                  <span className="block text-[11px] font-bold text-slate-800">Certificate</span>
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: ONLINE TRAINING COURSES */}
          <div className="lg:col-span-7 xl:col-span-7 space-y-4 text-left">
            <section id="courses" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#A76900]">
                    ACCREDITED CERTIFICATIONS
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black text-[#0A192F] tracking-tight mt-0.5">
                    Online Training Courses
                  </h2>
                </div>
                {isCoursesLoading && landingCourses.length === 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-900 bg-amber-50 border border-amber-200/90 px-3 py-1 rounded-md shadow-2xs self-start sm:self-auto animate-pulse">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                    <span>Loading Programs...</span>
                  </span>
                ) : (
                  <span className="text-xs font-mono font-bold text-slate-600 bg-white border border-slate-200 px-3 py-1 rounded-md shadow-2xs self-start sm:self-auto">
                    {landingCourses.length} Available Program{landingCourses.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>

              {/* 1. Loading Skeleton State */}
              {isCoursesLoading && landingCourses.length === 0 && (
                <div className="space-y-4 pt-1" aria-busy="true" aria-label="Loading available courses">
                  {[1, 2].map((n) => (
                    <div
                      key={`course-skeleton-${n}`}
                      className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs p-5 sm:p-6 space-y-4 animate-pulse"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="h-5 w-20 bg-amber-100/70 rounded" />
                          <div className="h-5 w-24 bg-emerald-100/70 rounded" />
                        </div>
                        <div className="h-6 w-24 bg-amber-100/80 rounded" />
                      </div>
                      <div className="space-y-2">
                        <div className="h-5 w-3/4 bg-slate-200 rounded" />
                        <div className="h-4 w-full bg-slate-100 rounded" />
                        <div className="h-4 w-4/5 bg-slate-100 rounded" />
                      </div>
                      <div className="flex items-center gap-3 pt-1">
                        <div className="h-4 w-28 bg-slate-100 rounded" />
                        <div className="h-4 w-28 bg-slate-100 rounded" />
                      </div>
                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                        <div className="h-3 w-40 bg-slate-100 rounded hidden sm:block" />
                        <div className="flex items-center gap-2">
                          <div className="h-9 w-36 bg-slate-100 rounded-lg" />
                          <div className="h-9 w-28 bg-amber-100 rounded-lg" />
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="py-2 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                    <span>Connecting to live course catalog...</span>
                  </div>
                </div>
              )}

              {/* 2. Error State with Retry Button */}
              {!isCoursesLoading && publicCoursesError && landingCourses.length === 0 && (
                <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4 shadow-2xs my-2">
                  <div className="w-12 h-12 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-slate-900">Unable to Load Course Catalog</h3>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      {publicCoursesError || 'We could not connect to the course catalog server. The server may be warming up. Please try again.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => refreshCourses()}
                    className="px-5 py-2.5 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-extrabold text-xs rounded-lg shadow-xs transition-all cursor-pointer inline-flex items-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Loading Courses</span>
                  </button>
                </div>
              )}

              {/* 3. Empty State (Only when loaded and genuinely 0 courses) */}
              {!isCoursesLoading && !publicCoursesError && landingCourses.length === 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3 shadow-2xs my-2">
                  <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-slate-800">No Published Programs Available</h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    There are currently no training programs open for public enrollment. Please check back soon or contact academy admissions.
                  </p>
                </div>
              )}

              {/* 4. Active Course Cards (When courses are loaded) */}
              {landingCourses.length > 0 && (
                <div className="flex flex-col gap-4 pt-1">
                  {landingCourses.map((c) => {
                    const fee = (c.fee !== undefined && Number(c.fee) !== 499) ? Number(c.fee) : 750.0;
                    const isSelected = activeLandingCourse?.id === c.id;

                    return (
                      <div
                        key={c.id}
                        onClick={() => setSelectedCourseId(c.id)}
                        className={`bg-white rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between shadow-2xs hover:shadow-md cursor-pointer ${
                          isSelected ? 'border-amber-400 ring-2 ring-amber-400/20' : 'border-amber-200/80 hover:border-amber-400'
                        }`}
                      >
                        <div className="p-5 sm:p-6 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded">
                                {c.duration || '40Hrs'}
                              </span>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                CPD Accredited
                              </span>
                            </div>
                            <span className="text-lg font-black text-amber-600 font-mono">
                              £{fee.toFixed(2)} GBP
                            </span>
                          </div>

                          <div>
                            <h3 className="text-base sm:text-lg font-extrabold text-[#0A192F] leading-snug">
                              {c.title || c.name}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed mt-1">
                              {c.shortDescription || c.description}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                            <span className="flex items-center space-x-1.5 font-medium text-slate-700">
                              <BookOpen className="w-3.5 h-3.5 text-amber-600" />
                              <span>{c.modules?.length || 0} Core Modules</span>
                            </span>
                            <span>•</span>
                            <span className="flex items-center space-x-1.5 font-medium text-slate-700">
                              <Award className="w-3.5 h-3.5 text-amber-600" />
                              <span>Official Certificate</span>
                            </span>
                            <span>•</span>
                            <span className="text-slate-500">
                              Self-Paced 24/7 Access
                            </span>
                          </div>
                        </div>

                        <div className="p-3.5 sm:px-6 bg-slate-50/80 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                          <p className="text-[11px] text-slate-500 hidden sm:block">
                            Register free to access course introductions inside your Student Dashboard.
                          </p>
                          <div className="flex flex-col min-[420px]:flex-row items-stretch min-[420px]:items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/courses/${c.id}`);
                              }}
                              className="whitespace-nowrap flex-1 sm:flex-initial py-2.5 px-5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-xs rounded-full transition-colors cursor-pointer flex items-center justify-center space-x-1.5"
                            >
                              <span>Course Info & Syllabus</span>
                              <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCourseId(c.id);
                                if (user && token) {
                                  navigate(`/payment/${c.id}`);
                                } else {
                                  navigate('/register');
                                }
                              }}
                              className="whitespace-nowrap flex-1 sm:flex-initial py-2.5 px-6 bg-gradient-to-r from-[#FDB813] to-[#F5A623] hover:from-[#F5A623] hover:to-[#E0951C] text-[#0A192F] font-extrabold text-xs rounded-full shadow-2xs transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                            >
                              <span>{user && token ? `Enroll • £${fee.toFixed(2)}` : 'Enroll Now'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

        </div>
      </div>

      {/* LANDING FOOTER (Dark Navy & Gold Wave Design) */}
      <footer id="contact" className="relative bg-gradient-to-br from-[#0A1E46] via-[#071636] to-[#040E27] text-slate-200 text-xs overflow-hidden mt-8">
        {/* Top curved wave edge & gold crest trim matching page background (#F8F9FB) — mobile tailored curve */}
        <svg
          aria-hidden="true"
          viewBox="0 0 390 28"
          preserveAspectRatio="none"
          className="sm:hidden w-full h-6 block -mt-px pointer-events-none select-none"
        >
          <defs>
            <linearGradient id="vatFooterGoldGradMobile" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFE066" />
              <stop offset="40%" stopColor="#FDB813" />
              <stop offset="100%" stopColor="#E5980A" />
            </linearGradient>
          </defs>
          <path
            d="M0,15 C58,2 115,2 175,16 C220,23 275,24 390,24 L390,0 L0,0 Z"
            fill="#F8F9FB"
          />
          <path
            d="M0,15 C58,2 115,2 175,16 C220,23 275,24 390,24 L390,26.5 L170,26 C110,13 55,13 0,24 Z"
            fill="url(#vatFooterGoldGradMobile)"
          />
        </svg>

        {/* Top curved wave edge & gold crest trim — desktop */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 44"
          preserveAspectRatio="none"
          className="hidden sm:block w-full h-10 -mt-px pointer-events-none select-none"
        >
          <defs>
            <linearGradient id="vatFooterGoldGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFE066" />
              <stop offset="28%" stopColor="#FDB813" />
              <stop offset="100%" stopColor="#E5980A" />
            </linearGradient>
          </defs>
          <path
            d="M0,25 C115,3 230,3 365,24 C455,36 565,38 740,38 L1440,38 L1440,0 L0,0 Z"
            fill="#F8F9FB"
          />
          <path
            d="M0,25 C115,3 230,3 365,24 C455,36 565,38 740,38 L1440,38 L1440,40.5 L740,40.5 C555,40.5 445,38 355,27 C220,12 110,15 0,36 Z"
            fill="url(#vatFooterGoldGrad)"
          />
        </svg>

        {/* Bottom-right diagonal gold wave corner accent */}
        <svg
          aria-hidden="true"
          viewBox="0 0 260 100"
          preserveAspectRatio="none"
          className="absolute bottom-0 right-0 w-20 sm:w-44 h-8 sm:h-16 pointer-events-none select-none z-0"
        >
          <path
            d="M110,100 C168,78 212,40 260,0 L260,22 C222,52 184,82 145,100 Z"
            fill="#FDB813"
          />
          <path
            d="M145,100 C184,82 222,52 260,22 L260,100 Z"
            fill="#030A1C"
          />
        </svg>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-0 space-y-5 sm:space-y-6 relative z-10 text-left">

          <div className="grid grid-cols-2 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.25fr)] gap-y-6 sm:gap-y-8 gap-x-4 sm:gap-x-5 items-stretch">

            {/* Zone 1: White/Gold Brand Lockup on Top + Full-Width Description Below */}
            <div className="col-span-2 lg:col-span-1 lg:pr-5 lg:border-r lg:border-[#FDB813]/35 pb-5 border-b border-white/10 lg:border-b-0 lg:pb-0 flex flex-col justify-center">
              <div className="flex flex-col items-start space-y-3">
                <Link to="/" className="inline-flex items-center space-x-2.5 shrink-0 group transition-transform duration-200 hover:scale-[1.02]">
                  <img
                    src="/vat-logo.png"
                    alt="Virtual Autopsy"
                    className="h-11 sm:h-12 w-auto object-contain brightness-125 drop-shadow-[0_0_2px_rgba(255,255,255,0.45)]"
                  />
                  <div className="flex flex-col leading-none">
                    <span className="text-[15px] sm:text-base font-black tracking-wider text-white">
                      VIRTUAL
                    </span>
                    <span className="text-[15px] sm:text-base font-black tracking-wider text-white inline-flex items-center">
                      <span>AUT</span>
                      <svg
                        viewBox="0 0 24 24"
                        className="w-3.5 h-3.5 mx-[1px] inline-block rounded-full border border-white/80 shrink-0"
                        aria-hidden="true"
                      >
                        <clipPath id="vatUkBadgeClip">
                          <circle cx="12" cy="12" r="11.5" />
                        </clipPath>
                        <g clipPath="url(#vatUkBadgeClip)">
                          <rect width="24" height="24" fill="#012169" />
                          <path d="M0,0 L24,24 M24,0 L0,24" stroke="#FFF" strokeWidth="4.2" />
                          <path d="M0,0 L24,24 M24,0 L0,24" stroke="#C8102E" strokeWidth="2.2" />
                          <path d="M12,0 V24 M0,12 H24" stroke="#FFF" strokeWidth="6" />
                          <path d="M12,0 V24 M0,12 H24" stroke="#C8102E" strokeWidth="3.6" />
                        </g>
                      </svg>
                      <span>PSY</span>
                      <sup className="text-[7px] font-bold ml-0.5 -top-1 text-slate-200">TM</sup>
                    </span>
                    <span className="text-[7.5px] sm:text-[8px] font-extrabold tracking-[0.16em] text-[#FDB813] mt-0.5">
                      GLOBAL SOLUTIONS
                    </span>
                  </div>
                </Link>

                <p className="text-slate-200/90 text-[11px] leading-relaxed w-full">
                  Pioneering post-mortem computational radiology and non-invasive forensic imaging. Accredited clinical curriculum, empowering pathologists and radiologists worldwide.
                </p>
              </div>
            </div>

            {/* Zone 2: CURRICULUM & NAVIGATION */}
            <div className="col-span-1 lg:pl-1">
              <h4 className="font-bold text-[10.5px] sm:text-[11px] uppercase tracking-wider text-[#FDB813] mb-3">
                CURRICULUM & NAVIGATION
              </h4>
              <ul className="space-y-2.5 font-medium text-slate-200">
                <li>
                  <button onClick={() => scrollToSection('hero')} className="hover:text-[#FDB813] transition-colors cursor-pointer text-left">
                    Home
                  </button>
                </li>
                <li>
                  <button onClick={() => scrollToSection('about')} className="hover:text-[#FDB813] transition-colors cursor-pointer text-left">
                    About the Academy
                  </button>
                </li>
                <li>
                  <button onClick={() => scrollToSection('courses')} className="hover:text-[#FDB813] transition-colors cursor-pointer text-left">
                    Online Training Courses
                  </button>
                </li>
              </ul>
            </div>

            {/* Zone 3: COMPLIANCE & LEGAL */}
            <div className="col-span-1">
              <h4 className="font-bold text-[10.5px] sm:text-[11px] uppercase tracking-wider text-[#FDB813] mb-3">
                COMPLIANCE & LEGAL
              </h4>
              <ul className="space-y-2.5 font-medium text-slate-200">
                <li>
                  <Link to="/terms" className="hover:text-[#FDB813] transition-colors">
                    Terms & Conditions
                  </Link>
                </li>
                <li>
                  <Link to="/privacy-policy" className="hover:text-[#FDB813] transition-colors">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/refund-policy" className="hover:text-[#FDB813] transition-colors">
                    Refund & Cancellation Policy
                  </Link>
                </li>
              </ul>
            </div>

            {/* Zone 4: FORENSIC SUPPORT */}
            <div className="col-span-2 sm:col-span-1 lg:pr-5 lg:border-r lg:border-[#FDB813]/35 space-y-2">
              <h4 className="font-bold text-[10.5px] sm:text-[11px] uppercase tracking-wider text-[#FDB813] mb-3 whitespace-nowrap">
                FORENSIC SUPPORT
              </h4>
              <div className="text-[11px] text-slate-200 leading-relaxed space-y-1.5">
                <p>Virtual Autopsy Global Solutions</p>
                <p>Forensic Imaging Directorate</p>
                <a
                  href="mailto:training@virtualautopsyuk.com"
                  className="inline-flex items-center space-x-1.5 text-white hover:text-[#FDB813] font-medium transition-colors pt-0.5 whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
                  <span>training@virtualautopsyuk.com</span>
                </a>
              </div>
            </div>

            {/* Zone 5: Dev Info + Follow Us Stacked & Centered */}
            <div className="col-span-2 sm:col-span-1 lg:pl-1 pt-3 sm:pt-0 border-t border-white/10 sm:border-t-0 space-y-4 flex flex-col items-center justify-center text-center">
              <TeamNamesSlider variant="column-dark" />

              <div className="space-y-2 flex flex-col items-center justify-center text-center w-full">
                <h4 className="font-extrabold text-[10.5px] sm:text-[11px] uppercase tracking-wider text-[#FDB813] text-center">
                  FOLLOW US
                </h4>
                <div className="flex items-center justify-center gap-2.5">
                  {/* LinkedIn Link */}
                  <a
                    href="https://www.linkedin.com/company/virtualautopsysolutionsukltd/"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="LinkedIn"
                    className="relative group w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/15 hover:bg-[#FDB813] hover:border-[#FDB813] hover:text-[#08183A] text-white transition-all flex items-center justify-center shadow-xs"
                  >
                    <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.25V10.9H6.46M7.86 6.78a1.62 1.62 0 1 0 0 3.24 1.62 1.62 0 0 0 0-3.24z" />
                    </svg>
                    <span className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30 bg-[#0A192F] border border-[#FDB813]/40 text-white text-[10px] font-semibold py-0.5 px-2 rounded-md shadow-md whitespace-nowrap">
                      LinkedIn
                    </span>
                  </a>

                  {/* Global Website Link */}
                  <a
                    href="https://www.virtualautopsyglobal.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Virtual Autopsy Global Website"
                    className="relative group w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/15 hover:bg-[#FDB813] hover:border-[#FDB813] hover:text-[#08183A] text-white transition-all flex items-center justify-center shadow-xs"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="absolute -top-1 -right-1 text-[7px] font-black tracking-tight px-1 py-0.2 rounded-full bg-[#FDB813] text-[#08183A] shadow-2xs">
                      GL
                    </span>
                    <span className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30 bg-[#0A192F] border border-[#FDB813]/40 text-white text-[10px] font-semibold py-0.5 px-2 rounded-md shadow-md whitespace-nowrap">
                      Virtual Autopsy Global
                    </span>
                  </a>

                  {/* India Website Link */}
                  <a
                    href="https://virtualautopsyindia.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Virtual Autopsy India Website"
                    className="relative group w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/15 hover:bg-[#FDB813] hover:border-[#FDB813] hover:text-[#08183A] text-white transition-all flex items-center justify-center shadow-xs"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span className="absolute -top-1 -right-1 text-[7px] font-black tracking-tight px-1 py-0.2 rounded-full bg-[#FDB813] text-[#08183A] shadow-2xs">
                      IN
                    </span>
                    <span className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30 bg-[#0A192F] border border-[#FDB813]/40 text-white text-[10px] font-semibold py-0.5 px-2 rounded-md shadow-md whitespace-nowrap">
                      Virtual Autopsy India
                    </span>
                  </a>
                </div>
              </div>
            </div>

          </div>

          {/* Bottom Bar: Compact & Centered Both Horizontally and Vertically */}
          <div className="py-2.5 sm:py-3 border-t border-[#FDB813]/45 flex items-center justify-center text-center text-[10px] sm:text-[10.5px] text-slate-300">
            <p className="font-medium leading-snug px-4 sm:px-0">
              © 2026 Virtual Autopsy Global Solutions Academy. All rights reserved.
            </p>
          </div>

        </div>
      </footer>

    </div>
  );
};
