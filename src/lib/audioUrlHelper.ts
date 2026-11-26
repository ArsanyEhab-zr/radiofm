export interface AudioUrlValidationResult {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
  hint?: string;
  isInsecureHttp?: boolean;
  sourceLabel?: string;
}

const DIRECT_AUDIO_EXT_REGEX = /\.(mp3|m4a|ogg|aac|wav|opus|flac)$/i;
const WEB_PAGE_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'soundcloud.com',
  'www.soundcloud.com',
  'facebook.com',
  'www.facebook.com',
  'fb.watch',
  'drive.google.com',
];

const normalizeRawAudioUrl = (rawUrl: string): string => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  return trimmed.replace(/ /g, '%20');
};

/**
 * Validates a Live Broadcast Stream URL (enforcing secure HTTPS for production Android/Web playback).
 */
export const validateLiveStreamUrl = (
  rawUrl: string
): AudioUrlValidationResult => {
  const normalizedUrl = normalizeRawAudioUrl(rawUrl);
  if (!normalizedUrl) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'من فضلك الصق رابط البث المباشر المؤمّن أولاً.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return {
      valid: false,
      normalizedUrl,
      error: 'صيغة رابط البث غير صحيحة. تأكد من نسخ الرابط بالكامل.',
    };
  }

  if (parsed.protocol === 'http:') {
    return {
      valid: false,
      normalizedUrl,
      isInsecureHttp: true,
      error:
        'تنبيه مهم: هذا الرابط غير مؤمّن. الهواتف والمتصفحات تمنع تشغيل الصوت غير المشفّر؛ من فضلك استخدم رابط البث الآمن.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl,
      error: 'يجب أن يكون رابط البث المباشر رابطاً آمناً ومشفّراً فقط.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host.endsWith('archive.org') && path.startsWith('/details/')) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'هذا رابط صفحة موقع وليس رابط بث صوتي مباشر. استخدم رابط الاستماع المباشر لمحطة البث.',
    };
  }

  if (WEB_PAGE_HOSTS.includes(host)) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'هذا رابط صفحة موقع وليس رابط بث صوتي مباشر. استخدم رابط الاستماع المباشر لمحطة الكنيسة.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    sourceLabel: 'رابط بث مباشر مؤمّن وجاهز للتشغيل',
  };
};

/**
 * Validates and normalizes direct external audio file URLs (only used via the optional manual URL drawer).
 */
export const validateAndNormalizeTrackUrl = (
  rawUrl: string
): AudioUrlValidationResult => {
  const normalizedUrl = normalizeRawAudioUrl(rawUrl);
  if (!normalizedUrl) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'من فضلك الصق رابط ملف الصوت المباشر.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return {
      valid: false,
      normalizedUrl,
      error: 'الرابط غير مكتمل أو غير صحيح. تأكد من نسخ الرابط بالكامل.',
    };
  }

  if (parsed.protocol === 'http:') {
    return {
      valid: false,
      normalizedUrl,
      isInsecureHttp: true,
      error:
        'هذا الرابط غير مؤمّن ولن يعمل على الهواتف الحديثة. استبدله برابط آمن أو ارفع الملف مباشرة من جهازك.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl,
      error: 'يجب أن يكون رابط ملف الصوت رابطاً آمناً ومشفّراً.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const decodedPath = (() => {
    try {
      return decodeURIComponent(parsed.pathname);
    } catch {
      return parsed.pathname;
    }
  })();
  const lowerPath = decodedPath.toLowerCase();

  if (
    host.endsWith('archive.org') &&
    (lowerPath.startsWith('/details/') || lowerPath.startsWith('/metadata/'))
  ) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'هذا رابط صفحة وليس رابط ملف صوت مباشر. انسخ رابط التحميل المباشر للملف الصوتي أو ارفع الملف من جهازك.',
    };
  }

  if (
    host.endsWith('archive.org') &&
    lowerPath.startsWith('/download/') &&
    !DIRECT_AUDIO_EXT_REGEX.test(lowerPath)
  ) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'هذا رابط مجلد بدون اسم الملف الصوتي. انسخ الرابط المباشر للملف الصوتي نفسه.',
    };
  }

  if (WEB_PAGE_HOSTS.includes(host)) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'هذا رابط صفحة موقع وليس ملف صوت مباشر. استخدم زر رفع الملف الصوتي من جهازك بدلاً من ذلك.',
    };
  }

  if (!DIRECT_AUDIO_EXT_REGEX.test(lowerPath)) {
    return {
      valid: false,
      normalizedUrl,
      error:
        'تأكد أن الرابط يشير مباشرةً إلى ملف صوتي صالح للتشغيل، أو ارفع الملف من جهازك.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    sourceLabel: 'رابط صوتي مباشر ومؤمّن',
    hint: 'رابط صوتي مباشر ومؤمّن — جاهز للإضافة.',
  };
};
