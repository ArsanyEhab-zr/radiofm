import type {
  DailyScheduleItem,
  FillerTrack,
  RadioState,
} from '@/types/radio';

export const STATION_CONFIG = {
  stationName:
    import.meta.env?.VITE_STATION_NAME?.trim() || 'راديو المنجلية الأرثوذكسية',
  stationSubtitle:
    import.meta.env?.VITE_STATION_SUBTITLE?.trim() || '',
  defaultLogoUrl: '/logo-cutout.png',
  developerSignature: 'Arsany zika',
  pollingIntervalMs: 30_000,
} as const;

export const SAIDI_COPY = {
  welcomeHeader: 'نوّرت راديو المنجلية الأرثوذكسية.. بركة كبيرة وجودك معانا',
  powerOffState: 'الراديو مطفي دلوقتي.. دوس على تشغيل الراديو واسمع البركة على طول',
  tuningState: 'اصبر علينا لحظة.. بنظبط الموجة عالصوت الصافي',
  liveBroadcastActive: 'بث مباشر الآن على راديو المنجلية الأرثوذكسية.. صلّوا من أجلنا',
  scheduledPrayerSubline: 'صلوات الكنيسة اليومية بتوقيت مصر',
  fillerLoopSubline: 'ترانيم وتسبحة الكنيسة لحين موعد الصلاة القادمة',
  waitingForNextPrayer: 'لا توجد صلاة جارية الآن',
  emptyGapPlayNotice:
    'لا توجد ملفات مضافة حالياً بين الصلوات — سيبدأ البث تلقائياً في موعد الصلاة القادمة',
  idleEmptyState:
    'لا توجد ملفات مضافة حالياً بين الصلوات — سيبدأ البث تلقائياً في موعد الصلاة القادمة',
  shareButton: 'شير البركة دي مع حبايبك من أسوان لإسكندرية',
  shareCopied: 'اتنسخ رابط الراديو.. ابعته لحبايبك في كل مكان وشارِكهم البركة',
  streamError:
    'الموجة فيها تشويش بسيط من الشبكة.. دوس على إعادة الضبط وهترجع صافية',
} as const;

export const SEED_RADIO_STATE: RadioState = {
  id: 1,
  is_live: false,
  live_title: 'بث مباشر — راديو المنجلية الأرثوذكسية',
  live_stream_url: '',
  station_name: STATION_CONFIG.stationName,
  station_subtitle: '',
  logo_url: STATION_CONFIG.defaultLogoUrl,
  updated_at: new Date().toISOString(),
};

export const SEED_DAILY_SCHEDULE: DailyScheduleItem[] = [
  {
    id: 'seed-sched-01',
    title: 'صلاة نصف الليل - الخدمة الأولى',
    start_time: '00:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/01-midnight-service-1.mp3',
    duration_seconds: 1439,
    is_active: true,
  },
  {
    id: 'seed-sched-02',
    title: 'صلاة نصف الليل - الخدمة الثانية',
    start_time: '00:00',
    sequence_order: 2,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/02-midnight-service-2.mp3',
    duration_seconds: 1353,
    is_active: true,
  },
  {
    id: 'seed-sched-03',
    title: 'صلاة نصف الليل - الخدمة الثالثة',
    start_time: '00:00',
    sequence_order: 3,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/03-midnight-service-3.mp3',
    duration_seconds: 1720,
    is_active: true,
  },
  {
    id: 'seed-sched-04',
    title: 'تسبحة نصف الليل',
    start_time: '00:00',
    sequence_order: 4,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/04-midnight-tasbeha.mp3',
    duration_seconds: 3252,
    is_active: true,
  },
  {
    id: 'seed-sched-05',
    title: 'صلاة باكر',
    start_time: '06:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/05-baker-prayer.mp3',
    duration_seconds: 4391,
    is_active: true,
  },
  {
    id: 'seed-sched-06',
    title: 'القداس الإلهي',
    start_time: '06:00',
    sequence_order: 2,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/06-divine-liturgy.mp3',
    duration_seconds: 5224,
    is_active: true,
  },
  {
    id: 'seed-sched-07',
    title: 'صلاة الساعة الثالثة',
    start_time: '09:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/07-third-hour.mp3',
    duration_seconds: 3143,
    is_active: true,
  },
  {
    id: 'seed-sched-08',
    title: 'صلاة الساعة السادسة',
    start_time: '12:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/08-sixth-hour.mp3',
    duration_seconds: 2976,
    is_active: true,
  },
  {
    id: 'seed-sched-09',
    title: 'صلاة الساعة التاسعة',
    start_time: '15:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/09-ninth-hour.mp3',
    duration_seconds: 2790,
    is_active: true,
  },
  {
    id: 'seed-sched-10',
    title: 'صلاة الغروب',
    start_time: '17:00',
    sequence_order: 1,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/10-sunset-prayer.mp3',
    duration_seconds: 1991,
    is_active: true,
  },
  {
    id: 'seed-sched-11',
    title: 'صلاة النوم',
    start_time: '17:00',
    sequence_order: 2,
    audio_url:
      'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/11-compline-prayer.mp3',
    duration_seconds: 2735,
    is_active: true,
  },
];

/**
 * Intentionally empty — filler audio between scheduled prayers is managed
 * exclusively by the church admin via the standalone Admin Studio App.
 */
export const SEED_FILLER_TRACKS: FillerTrack[] = [];
