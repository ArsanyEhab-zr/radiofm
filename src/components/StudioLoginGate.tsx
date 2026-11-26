import React, { useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { BrassCrestBadge } from '@/components/BrassCrestBadge';
import {
  BrassCornerProtector,
  ClassicalArabicDivider,
} from '@/components/BrassHardware';
import { verifyChurchAdmin } from '@/lib/radioSync';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface StudioLoginGateProps {
  stationName: string;
  logoUrl: string;
  externalError?: string | null;
  onAdminAuthenticated?: () => void;
  onEnterDemoMode: () => void;
}

export const StudioLoginGate: React.FC<StudioLoginGateProps> = React.memo(({
  stationName,
  logoUrl,
  externalError = null,
  onAdminAuthenticated,
  onEnterDemoMode,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isDirtyRef = useRef(false);

  const displayedError = errorMessage || (!isDirtyRef.current ? externalError : null);

  const handleSupabaseLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setErrorMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('من فضلك اكتب البريد الإلكتروني وكلمة السر الأول.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error || !data.user) {
        setErrorMessage(
          'البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من بيانات مشرف الإذاعة وحاول تاني.'
        );
        return;
      }

      const isAdmin = await verifyChurchAdmin(data.user.id);
      if (!isAdmin) {
        await supabase.auth.signOut();
        setErrorMessage(
          'الحساب صحيح لكنه غير مضاف في قائمة مشرفي غرفة الإذاعة. تواصل مع مسؤول الكنيسة لتفعيل الصلاحية أولاً.'
        );
        return;
      }

      onAdminAuthenticated?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-dvh px-3 py-8 sm:px-6">
      <div aria-hidden="true" className="grain-overlay fixed inset-0 z-0" />

      <div className="relative z-10 mx-auto max-w-lg">
        {isSupabaseConfigured && (
          <div className="mb-4 flex justify-center">
            <span className="inline-flex items-center gap-2 rounded-xl border border-brass-500/70 bg-mahogany-900/95 px-3.5 py-2 font-kufi text-xs font-semibold text-brass-200 shadow-inner">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]"
              />
              <span>متصل بقاعدة البيانات المباشرة</span>
            </span>
          </div>
        )}

        <main className="relative z-0 overflow-hidden rounded-[26px] border-2 border-brass-700/85 mahogany-cabinet px-5 py-7 shadow-cabinet sm:p-8">
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />
          <BrassCornerProtector corner="bottom-right" />
          <BrassCornerProtector corner="bottom-left" />

          <div className="relative z-10 flex flex-col items-center text-center">
            <BrassCrestBadge
              logoUrl={logoUrl}
              stationName={stationName}
              compact
            />

            <h1 className="mt-4 font-calligraphy text-2xl font-bold text-dial-cream calligraphy-engraved sm:text-3xl">
              غرفة إذاعة راديو المنجلية الأرثوذكسية
            </h1>
            <p className="mt-1 font-body text-sm text-brass-200/85 sm:text-base">
              تطبيق الإدارة الخاص بجدول الصلوات اليومية وملفات أوقات الفراغ والبث المباشر
            </p>
          </div>

          <ClassicalArabicDivider className="my-5" />

          {isSupabaseConfigured ? (
            <form onSubmit={handleSupabaseLogin} className="relative z-10 space-y-4">
              <div>
                <label
                  htmlFor="admin-email"
                  className="mb-1.5 block font-kufi text-sm font-semibold text-brass-200"
                >
                  البريد الإلكتروني للمشرف
                </label>
                <input
                  id="admin-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  required
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={email}
                  onChange={(e) => {
                    isDirtyRef.current = true;
                    setEmail(e.target.value);
                  }}
                  placeholder="admin@church.org"
                  dir="ltr"
                  className="min-h-[46px] w-full rounded-xl border border-brass-700/80 bg-mahogany-950/90 px-3.5 py-2.5 text-left font-kufi text-base text-dial-cream placeholder:text-brass-300/35 focus:border-dial-glow focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="mb-1.5 block font-kufi text-sm font-semibold text-brass-200"
                >
                  كلمة المرور
                </label>
                <div className="relative flex items-center">
                  <input
                    id="admin-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="done"
                    value={password}
                    onChange={(e) => {
                      isDirtyRef.current = true;
                      setPassword(e.target.value);
                    }}
                    dir="ltr"
                    className="min-h-[46px] w-full rounded-xl border border-brass-700/80 bg-mahogany-950/90 py-2.5 pl-12 pr-3.5 text-left font-kufi text-base text-dial-cream placeholder:text-brass-300/35 focus:border-dial-glow focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                    }
                    className="absolute left-1.5 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-brass-300 transition-colors hover:bg-mahogany-800 hover:text-dial-glow"
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Eye aria-hidden="true" className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {displayedError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="rounded-xl border border-red-500/70 bg-red-950/60 px-3.5 py-2.5 font-kufi text-xs font-semibold text-red-200 sm:text-sm"
                >
                  {displayedError}
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-300/80 brass-plate px-5 py-3 font-kufi text-sm font-bold text-mahogany-950 shadow-lg transition-transform duration-150 hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Lock aria-hidden="true" className="h-4 w-4" />
                <span>{isSubmitting ? 'جارٍ التحقق…' : 'دخول غرفة الإذاعة'}</span>
              </button>
            </form>
          ) : (
            <div className="relative z-10 space-y-4">
              <div className="rounded-xl border border-brass-600/70 bg-mahogany-950/85 p-4 text-right shadow-inner">
                <p className="font-kufi text-sm font-bold text-dial-glow">
                  وضع التجربة المحلي شغال دلوقتي
                </p>
                <p className="mt-1.5 font-body text-sm leading-relaxed text-dial-cream/90">
                  إعدادات الاتصال بقاعدة البيانات المباشرة غير مفعّلة حالياً. يمكنك دخول غرفة الإذاعة الآن لتجربة تعديل جدول الصلوات وملفات ما بين الصلوات والبث المباشر محلياً.
                </p>
              </div>

              <button
                type="button"
                onClick={onEnterDemoMode}
                className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-300/85 brass-plate px-5 py-3 font-kufi text-sm font-bold text-mahogany-950 shadow-lg transition-transform duration-150 hover:scale-[1.01] active:scale-[0.99]"
              >
                <KeyRound aria-hidden="true" className="h-4 w-4" />
                <span>دخول غرفة الإذاعة (وضع التجربة)</span>
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
});

StudioLoginGate.displayName = 'StudioLoginGate';
