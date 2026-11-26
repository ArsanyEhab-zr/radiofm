import { toArabicDigits } from '@/lib/cairoSchedule';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type UploadProgressStage = 'compressing' | 'uploading' | 'saving';

export interface UploadedAudioAsset {
  audio_url: string;
  github_asset_id: number;
  filename: string;
  size: number;
  original_size: number;
  compressed: boolean;
}

/**
 * Audited GitHub Releases configuration for Mar Botros / Al-Mangalia Radio.
 * Reuses the exact existing repository (`mrbotrs30-alt/marbotrs-radio-audio`)
 * and release tag (`audio-v1`) so all previously uploaded prayers remain intact.
 */
export const GITHUB_RELEASE_CONFIG = {
  owner:
    (import.meta.env?.VITE_GITHUB_OWNER as string | undefined)?.trim() ||
    'mrbotrs30-alt',
  repo:
    (import.meta.env?.VITE_GITHUB_REPO as string | undefined)?.trim() ||
    'marbotrs-radio-audio',
  releaseTag:
    (import.meta.env?.VITE_GITHUB_RELEASE_TAG as string | undefined)?.trim() ||
    'audio-v1',
  token:
    (import.meta.env?.VITE_GITHUB_TOKEN as string | undefined)?.trim() || '',
} as const;

const EDGE_FUNCTION_PATH = '/functions/v1/github-audio-manager';

/**
 * CRITICAL OOM GUARD THRESHOLDS FOR MOBILE WEBVIEW RAM:
 * Never call `decodeAudioData` on files exceeding 35 MB or 40 minutes (2400s).
 * Massive recordings bypass in-memory PCM decoding and stream directly as raw binary
 * to GitHub Releases (`uploads.github.com`, supporting up to 2 GB per file).
 */
const MAX_SAFE_COMPRESSION_FILE_BYTES = 35 * 1024 * 1024; // 35 MB
const MAX_SAFE_COMPRESSION_DURATION_SECONDS = 40 * 60; // 40 minutes
const TARGET_MP3_BITRATE_KBPS = 64; // 64 kbps mono MP3
const TARGET_SAMPLE_RATE = 22050; // 22.05 kHz speech/chant optimized sample rate
const LAME_BLOCK_SAMPLES = 1152 * 16; // 18,432 samples per encoding block (~36 KB reusable buffer)

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.ogg',
  '.aac',
  '.wav',
  '.opus',
  '.flac',
  '.webm',
]);

const getSupabaseEndpoints = (): {
  functionUrl: string;
  anonKey: string;
} => {
  const baseUrl = import.meta.env?.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY?.trim();
  if (!baseUrl || !anonKey) {
    throw new Error(
      'رفع الملفات الصوتي المباشر يتطلب الاتصال بقاعدة البيانات المباشرة.'
    );
  }
  return {
    functionUrl: `${baseUrl}${EDGE_FUNCTION_PATH}`,
    anonKey,
  };
};

const getActiveAccessToken = async (): Promise<string> => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('لم يتم الاتصال بحساب إدارة الإذاعة بعد.');
  }
  const { data, error } = await supabase.auth.getSession();
  let session = data.session;

  // Proactively refresh token if expiring within 2 minutes so long uploads never 401
  const nowSec = Math.floor(Date.now() / 1000);
  if (session?.expires_at && session.expires_at - nowSec < 120) {
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    if (refreshed?.data?.session) {
      session = refreshed.data.session;
    }
  }

  const token = session?.access_token;
  if (error || !token) {
    throw new Error('انتهت جلسة المشرف.. من فضلك سجّل الدخول مرة أخرى.');
  }
  return token;
};

const extractSafeExtension = (rawName: string): string => {
  const dotIdx = rawName.lastIndexOf('.');
  if (dotIdx === -1) return '.mp3';
  const ext = rawName
    .slice(dotIdx)
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '');
  return ALLOWED_AUDIO_EXTENSIONS.has(ext) ? ext : '.mp3';
};

/**
 * Generates a unique ASCII-safe filename for GitHub Release assets
 * to prevent 422 duplicate asset conflicts and ISO-8859-1 header errors.
 */
export const buildUniqueReleaseAssetName = (rawName: string): string => {
  const ext = extractSafeExtension(rawName);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `radio-${Date.now()}-${rand}${ext}`;
};

/**
 * Ensures header value is strictly ASCII (ISO-8859-1) while preserving file extension
 * so Arabic file names never cause XMLHttpRequest.setRequestHeader errors.
 */
const sanitizeHeaderFileName = (rawName: string): string => {
  const ext = extractSafeExtension(rawName);
  return `audio${ext}`;
};

/**
 * Formats live upload progress stage into clear Arabic status text for the Admin UI.
 */
export const formatUploadStageArabicLabel = (
  stage: UploadProgressStage,
  percent: number
): string => {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  if (stage === 'compressing') {
    return 'جارٍ ضغط الملف الصوتي لتقليل الحجم...';
  }
  if (stage === 'saving') {
    return 'جارٍ حفظ الرابط في الجدول...';
  }
  return `جارٍ رفع الملف إلى السحابة... ${clamped}%`;
};

/**
 * Reads exact audio duration locally from a user-selected File using an object URL.
 * Never sets crossOrigin and always revokes the temporary object URL cleanly.
 */
export const detectLocalAudioDuration = (
  file: File,
  fallbackSeconds = 180
): Promise<number> => {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined' || typeof URL === 'undefined') {
      resolve(fallbackSeconds);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';

    let settled = false;
    const finish = (seconds: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.removeEventListener('loadedmetadata', onLoaded);
      probe.removeEventListener('error', onError);
      probe.pause();
      probe.removeAttribute('src');
      probe.load();
      URL.revokeObjectURL(objectUrl);
      resolve(seconds);
    };

    const onLoaded = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 3) {
        finish(Math.round(probe.duration));
      } else {
        finish(fallbackSeconds);
      }
    };

    const onError = () => finish(fallbackSeconds);
    const timer = window.setTimeout(() => finish(fallbackSeconds), 6000);

    probe.addEventListener('loadedmetadata', onLoaded, { once: true });
    probe.addEventListener('error', onError, { once: true });
    probe.src = objectUrl;
  });
};

/**
 * Formats seconds into natural Arabic duration text (e.g. "المدة: ٤٥ دقيقة" or "المدة: ساعة و ١٣ دقيقة").
 */
export const formatArabicDurationLabel = (seconds: number): string => {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) {
    const unit =
      totalMinutes === 1 ? 'دقيقة' : totalMinutes <= 10 ? 'دقائق' : 'دقيقة';
    return `المدة: ${toArabicDigits(totalMinutes)} ${unit}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hourText =
    hours === 1
      ? 'ساعة'
      : hours === 2
        ? 'ساعتان'
        : `${toArabicDigits(hours)} ساعات`;
  if (mins === 0) {
    return `المدة: ${hourText}`;
  }
  return `المدة: ${hourText} و ${toArabicDigits(mins)} دقيقة`;
};

export const formatFileSizeArabicMb = (bytes: number): string => {
  const mb = Math.max(0.1, bytes / (1024 * 1024));
  return `${toArabicDigits(mb.toFixed(1))} ميجابايت`;
};

/**
 * STAGE A — Smart Safe Audio Compression (Memory-Safe for Android WebView):
 * Compresses normal audio files down to 64kbps mono MP3 before upload.
 *
 * CRITICAL OOM GUARD:
 * - Never calls `decodeAudioData` if `file.size > 35 MB` or `durationSeconds > 40 minutes`.
 * - Uses a 22,050 Hz AudioContext and a single reusable 36 KB `Int16Array` block
 *   to avoid full-file PCM duplication in mobile RAM.
 * - If the file exceeds the safe threshold or if compression throws for any reason,
 *   gracefully skips compression without crashing and returns the original File.
 */
export const compressAudioFileSafely = async (params: {
  file: File;
  durationSeconds?: number | null;
  onProgress?: (percent: number) => void;
}): Promise<{ file: File; compressed: boolean }> => {
  const { file, durationSeconds, onProgress } = params;

  // 1) Critical OOM Guard: skip full-file PCM decode on massive files (> 35 MB or > 40 mins)
  if (file.size > MAX_SAFE_COMPRESSION_FILE_BYTES) {
    onProgress?.(100);
    return { file, compressed: false };
  }

  if (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > MAX_SAFE_COMPRESSION_DURATION_SECONDS
  ) {
    onProgress?.(100);
    return { file, compressed: false };
  }

  // Skip if already a tiny file (< 350 KB) or already a compact <= 72kbps MP3
  const isMp3 =
    file.name.toLowerCase().endsWith('.mp3') || file.type === 'audio/mpeg';
  if (file.size < 350 * 1024) {
    onProgress?.(100);
    return { file, compressed: false };
  }
  if (
    isMp3 &&
    typeof durationSeconds === 'number' &&
    durationSeconds > 10 &&
    (file.size * 8) / durationSeconds <= 72_000
  ) {
    onProgress?.(100);
    return { file, compressed: false };
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (
          window as unknown as {
            webkitAudioContext?: typeof AudioContext;
          }
        ).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    onProgress?.(100);
    return { file, compressed: false };
  }

  let audioCtx: AudioContext | null = null;
  try {
    onProgress?.(5);
    audioCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
    const rawBuffer = await file.arrayBuffer();
    onProgress?.(18);

    const decodedBuffer = await audioCtx.decodeAudioData(rawBuffer);
    await audioCtx.close().catch(() => {});
    audioCtx = null;

    if (
      !Number.isFinite(decodedBuffer.duration) ||
      decodedBuffer.duration <= 0 ||
      decodedBuffer.duration > MAX_SAFE_COMPRESSION_DURATION_SECONDS
    ) {
      onProgress?.(100);
      return { file, compressed: false };
    }

    onProgress?.(25);
    const lameModule = await import('@breezystack/lamejs');
    const Mp3EncoderCtor =
      lameModule.Mp3Encoder ??
      (
        lameModule as unknown as {
          default?: { Mp3Encoder?: typeof lameModule.Mp3Encoder };
        }
      ).default?.Mp3Encoder;

    if (!Mp3EncoderCtor) {
      onProgress?.(100);
      return { file, compressed: false };
    }

    const sampleRate = decodedBuffer.sampleRate || TARGET_SAMPLE_RATE;
    const encoder = new Mp3EncoderCtor(1, sampleRate, TARGET_MP3_BITRATE_KBPS);

    const numChannels = decodedBuffer.numberOfChannels;
    const ch0 = decodedBuffer.getChannelData(0);
    const ch1 = numChannels > 1 ? decodedBuffer.getChannelData(1) : null;
    const totalSamples = decodedBuffer.length;

    // Reusable 36 KB block buffer — zero full-file Int16Array allocation
    const pcmBlock = new Int16Array(LAME_BLOCK_SAMPLES);
    const mp3Chunks: BlobPart[] = [];

    let blockCounter = 0;
    for (let offset = 0; offset < totalSamples; offset += LAME_BLOCK_SAMPLES) {
      const len = Math.min(LAME_BLOCK_SAMPLES, totalSamples - offset);

      if (ch1) {
        for (let i = 0; i < len; i++) {
          const mixed = (ch0[offset + i] + ch1[offset + i]) * 0.5;
          const clamped = mixed < -1 ? -1 : mixed > 1 ? 1 : mixed;
          pcmBlock[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        }
      } else {
        for (let i = 0; i < len; i++) {
          const sample = ch0[offset + i];
          const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
          pcmBlock[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        }
      }

      const slice =
        len === LAME_BLOCK_SAMPLES ? pcmBlock : pcmBlock.subarray(0, len);
      const encoded = encoder.encodeBuffer(slice);
      if (encoded.length > 0) {
        mp3Chunks.push(new Uint8Array(encoded));
      }

      blockCounter += 1;
      if (blockCounter % 10 === 0) {
        const pct = Math.min(
          95,
          25 + Math.round(((offset + len) / totalSamples) * 70)
        );
        onProgress?.(pct);
        // Yield to WebView UI thread so progress bar animates smoothly without ANR
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      mp3Chunks.push(new Uint8Array(tail));
    }

    const compressedBlob = new Blob(mp3Chunks, { type: 'audio/mpeg' });
    onProgress?.(100);

    // Only use compressed output if valid and smaller than the original file
    if (
      compressedBlob.size > 1024 &&
      compressedBlob.size < file.size * 0.95
    ) {
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
      const compressedFile = new File([compressedBlob], `${baseName}.mp3`, {
        type: 'audio/mpeg',
        lastModified: Date.now(),
      });
      return { file: compressedFile, compressed: true };
    }

    return { file, compressed: false };
  } catch {
    // Graceful fallback: never crash on compression failure; upload original file
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
    }
    onProgress?.(100);
    return { file, compressed: false };
  }
};

/**
 * Ensures the designated GitHub Release (`audio-v1`) exists on `{owner}/{repo}`
 * when direct GitHub API token (`VITE_GITHUB_TOKEN`) is used.
 */
export const ensureGithubReleaseExists = async (params?: {
  owner?: string;
  repo?: string;
  tag?: string;
  token?: string;
}): Promise<number> => {
  const owner = params?.owner || GITHUB_RELEASE_CONFIG.owner;
  const repo = params?.repo || GITHUB_RELEASE_CONFIG.repo;
  const tag = params?.tag || GITHUB_RELEASE_CONFIG.releaseTag;
  const token = params?.token || GITHUB_RELEASE_CONFIG.token;

  if (!token) {
    throw new Error('GitHub token is not configured for direct API call.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const tagUrl = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const existingRes = await fetch(tagUrl, { method: 'GET', headers });
  if (existingRes.ok) {
    const existing = (await existingRes.json()) as { id: number };
    return existing.id;
  }

  if (existingRes.status !== 404) {
    throw new Error(`تعذر التحقق من إصدار GitHub Releases (${existingRes.status}).`);
  }

  const createRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/releases`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tag_name: tag,
        name: 'Church Radio Audio Library',
        body: 'Managed audio library for Orthodox Al-Mangalia Radio.',
        draft: false,
        prerelease: false,
      }),
    }
  );

  if (!createRes.ok) {
    throw new Error(`تعذر إنشاء إصدار GitHub Releases (${createRes.status}).`);
  }

  const created = (await createRes.json()) as { id: number };
  return created.id;
};

/**
 * STAGE B — Direct Binary Upload to GitHub Releases Assets Upload API
 * (`https://uploads.github.com/repos/{owner}/{repo}/releases/{release_id}/assets?name=...`)
 * via the authenticated `github-audio-manager` streaming bridge (or direct token when available).
 * Supports files up to 2 GB with real-time `XMLHttpRequest` progress events (0% -> 100%).
 */
const streamBinaryToGithubRelease = async (params: {
  file: File;
  originalSize: number;
  compressed: boolean;
  oldAssetId?: number | null;
  onUploadProgress?: (percent: number) => void;
}): Promise<UploadedAudioAsset> => {
  const { file, originalSize, compressed, oldAssetId, onUploadProgress } =
    params;
  const { functionUrl, anonKey } = getSupabaseEndpoints();
  const accessToken = await getActiveAccessToken();

  return new Promise<UploadedAudioAsset>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', functionUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', anonKey);
    xhr.setRequestHeader('Content-Type', file.type || 'audio/mpeg');
    xhr.setRequestHeader('x-file-name', sanitizeHeaderFileName(file.name));
    xhr.setRequestHeader('x-file-size', String(file.size));

    if (
      typeof oldAssetId === 'number' &&
      Number.isSafeInteger(oldAssetId) &&
      oldAssetId > 0
    ) {
      xhr.setRequestHeader('x-old-asset-id', String(oldAssetId));
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(
          99,
          Math.max(1, Math.round((event.loaded / event.total) * 100))
        );
        onUploadProgress?.(pct);
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'انقطع الاتصال أثناء رفع الملف الصوتي إلى السحابة.. تأكد من اتصال الإنترنت وحاول مرة أخرى.'
        )
      );
    };

    xhr.onabort = () => {
      reject(new Error('تم إلغاء رفع الملف الصوتي.'));
    };

    xhr.onload = () => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.audio_url) {
        onUploadProgress?.(100);
        resolve({
          audio_url: String(parsed.audio_url),
          github_asset_id: Number(parsed.github_asset_id),
          filename: String(parsed.filename ?? ''),
          size: Number(parsed.size ?? file.size),
          original_size: originalSize,
          compressed,
        });
        return;
      }

      const serverMsg =
        typeof parsed?.error === 'string'
          ? parsed.error
          : `فشل رفع الملف الصوتي إلى السحابة (رمز الخطأ ${xhr.status}).`;
      reject(new Error(serverMsg));
    };

    xhr.send(file);
  });
};

/**
 * Complete 2-Stage Audio Upload Pipeline:
 *   Stage A: Smart Safe Compression (64kbps mono MP3 with 35MB / 40min OOM guard)
 *   Stage B: Direct Binary Upload to GitHub Releases (`uploads.github.com/.../assets?name=...`)
 *
 * Reports real-time progress via `onProgress(percent, stage)` for `'compressing' | 'uploading' | 'saving'`.
 */
export const uploadAudioToGithub = async (params: {
  file: File;
  durationSeconds?: number | null;
  oldAssetId?: number | null;
  oldAudioUrl?: string | null;
  onProgress?: (percent: number, stage: UploadProgressStage) => void;
}): Promise<UploadedAudioAsset> => {
  const {
    file,
    durationSeconds,
    oldAssetId,
    oldAudioUrl,
    onProgress,
  } = params;

  const originalSize = file.size;

  // Stage A: Smart Safe Audio Compression (Memory-Safe for Android WebView)
  onProgress?.(0, 'compressing');
  const { file: preparedFile, compressed } = await compressAudioFileSafely({
    file,
    durationSeconds,
    onProgress: (pct) => onProgress?.(pct, 'compressing'),
  });

  // Stage B: Direct Binary Upload to GitHub Releases
  onProgress?.(1, 'uploading');
  const uploaded = await streamBinaryToGithubRelease({
    file: preparedFile,
    originalSize,
    compressed,
    oldAssetId,
    onUploadProgress: (pct) => onProgress?.(pct, 'uploading'),
  });

  // If oldAudioUrl was replaced and oldAssetId wasn't provided, clean up old asset by URL
  if (!oldAssetId && oldAudioUrl && oldAudioUrl !== uploaded.audio_url) {
    void deleteGithubReleaseAsset(null, oldAudioUrl);
  }

  return uploaded;
};

export const uploadAudioToGithubReleases = uploadAudioToGithub;

/**
 * Deletes an uploaded audio asset from GitHub Releases (by `github_asset_id` or `audio_url`).
 * Silently treats missing/already-deleted or seed assets cleanly so admin deletions never fail.
 */
export const deleteGithubReleaseAsset = async (
  assetId: number | null | undefined,
  audioUrl?: string | null
): Promise<void> => {
  const hasValidAssetId =
    typeof assetId === 'number' &&
    Number.isSafeInteger(assetId) &&
    assetId > 0;
  const hasGithubUrl =
    typeof audioUrl === 'string' &&
    audioUrl.includes('github.com/') &&
    audioUrl.includes('/releases/download/');

  if (
    (!hasValidAssetId && !hasGithubUrl) ||
    !isSupabaseConfigured ||
    !supabase
  ) {
    return;
  }

  try {
    const { functionUrl, anonKey } = getSupabaseEndpoints();
    const accessToken = await getActiveAccessToken();
    await fetch(functionUrl, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        github_asset_id: hasValidAssetId ? assetId : undefined,
        audio_url: hasGithubUrl ? audioUrl : undefined,
      }),
    });
  } catch {
    // Non-blocking cleanup: DB deletion should not fail if asset was already removed
  }
};

export const deleteGithubAudioAsset = deleteGithubReleaseAsset;
