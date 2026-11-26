import { STATION_CONFIG } from '@/config/station';

interface MediaSessionPayload {
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  isPlaying: boolean;
}

interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onPreviousChannel?: () => void;
  onNextChannel?: () => void;
}

export const updateMediaSessionMetadata = ({
  title,
  artist,
  album,
  artworkUrl,
  isPlaying,
}: MediaSessionPayload): void => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const resolveUrl = (path: string) =>
    path.startsWith('http') ? path : `${origin}${path}`;

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || STATION_CONFIG.stationName,
      artist: artist || STATION_CONFIG.stationName,
      album: album || STATION_CONFIG.stationName,
      artwork: [
        {
          src: resolveUrl('/icon-192.png'),
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: resolveUrl('/icon-512.png'),
          sizes: '512x512',
          type: 'image/png',
        },
        {
          src: resolveUrl(artworkUrl || '/logo-cutout.png'),
          sizes: '1024x1024',
          type: 'image/png',
        },
      ],
    });

    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  } catch {
    // Some browsers restrict MediaMetadata in insecure contexts
  }
};

export const registerMediaSessionHandlers = (
  handlers: MediaSessionHandlers
): (() => void) => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => {};
  }

  const safeSet = (
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null
  ) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Action not supported on this browser/OS
    }
  };

  safeSet('play', handlers.onPlay);
  safeSet('pause', handlers.onPause);
  safeSet('stop', handlers.onStop);
  safeSet('previoustrack', handlers.onPreviousChannel ?? null);
  safeSet('nexttrack', handlers.onNextChannel ?? null);

  return () => {
    safeSet('play', null);
    safeSet('pause', null);
    safeSet('stop', null);
    safeSet('previoustrack', null);
    safeSet('nexttrack', null);
  };
};
