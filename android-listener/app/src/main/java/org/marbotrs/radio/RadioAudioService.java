package org.marbotrs.radio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import org.json.JSONObject;

/**
 * Bulletproof native foreground audio service for Orthodox Al-Mangalia Radio.
 * Uses ExoPlayer, PARTIAL_WAKE_LOCK, WIFI_MODE_FULL_HIGH_PERF, AudioFocusRequest (API 26+),
 * MediaSessionCompat, and NotificationCompat.MediaStyle so playback continues uninterrupted
 * on Honor (MagicOS) and Android 14+ devices with the screen locked or app backgrounded.
 */
public class RadioAudioService extends Service {

    public static final String CHANNEL_ID = "al_mangalia_radio_channel";
    public static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_PLAY = "org.marbotrs.radio.action.PLAY";
    public static final String ACTION_PAUSE = "org.marbotrs.radio.action.PAUSE";
    public static final String ACTION_TOGGLE = "org.marbotrs.radio.action.TOGGLE";
    public static final String ACTION_STOP = "org.marbotrs.radio.action.STOP";
    public static final String ACTION_SET_VOLUME = "org.marbotrs.radio.action.SET_VOLUME";
    public static final String ACTION_UPDATE_METADATA = "org.marbotrs.radio.action.UPDATE_METADATA";

    public static final String EXTRA_URL = "url";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTEXT = "subtext";
    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_TRACK_KEY = "trackKey";
    public static final String EXTRA_SEEK_SECONDS = "seekSeconds";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_IS_LIVE = "isLive";
    public static final String EXTRA_FORCE_RELOAD = "forceReload";

    public static final String STATE_IDLE = "idle";
    public static final String STATE_BUFFERING = "buffering";
    public static final String STATE_PLAYING = "playing";
    public static final String STATE_PAUSED = "paused";
    public static final String STATE_STOPPED = "stopped";
    public static final String STATE_ERROR = "error";

    private static final String NOTIFICATION_TITLE = "راديو المنجلية الأرثوذكسية";
    private static final String DEFAULT_SUBTEXT = "بث مباشر";
    private static final String FILLER_SUBTEXT = RadioProgramStore.FILLER_SUBTEXT;
    private static final String PREFS_STATE = "al_mangalia_playback_state";
    private static final String KEY_WAS_PLAYING = "was_playing";
    private static final String KEY_URL = "url";
    private static final String KEY_BASE_URL = "base_url";
    private static final String KEY_TITLE = "title";
    private static final String KEY_SUBTEXT = "subtext";
    private static final String KEY_MODE = "mode";
    private static final String KEY_TRACK_KEY = "track_key";
    private static final String KEY_IS_LIVE = "is_live";
    private static final String KEY_VOLUME = "volume";

    private static final long BOUNDARY_JS_GRACE_MS = 1_500L;
    private static final long NETWORK_OFFLINE_RECHECK_MS = 15_000L;
    private static final int MAX_LIVE_AUTO_RETRIES = 8;
    private static final int MAX_TRACK_AUTO_RETRIES = 4;

    public interface PlaybackListener {
        void onPlaybackStateChanged(@NonNull PlaybackSnapshot snapshot);
        void onTrackEnded(@NonNull PlaybackSnapshot snapshot);
    }

    public static final class PlaybackSnapshot {
        public final String state;
        public final String url;
        public final String trackKey;
        public final String title;
        public final String subtext;
        public final String mode;
        public final boolean isLive;
        public final float volume;
        public final long positionMs;
        public final String errorMessage;

        public PlaybackSnapshot(
                String state,
                String url,
                String trackKey,
                String title,
                String subtext,
                String mode,
                boolean isLive,
                float volume,
                long positionMs,
                String errorMessage
        ) {
            this.state = state;
            this.url = url;
            this.trackKey = trackKey;
            this.title = title;
            this.subtext = subtext;
            this.mode = mode;
            this.isLive = isLive;
            this.volume = volume;
            this.positionMs = positionMs;
            this.errorMessage = errorMessage;
        }

        public static PlaybackSnapshot stopped() {
            return new PlaybackSnapshot(
                    STATE_STOPPED,
                    "",
                    "",
                    NOTIFICATION_TITLE,
                    DEFAULT_SUBTEXT,
                    "idle",
                    false,
                    0.8f,
                    0L,
                    ""
            );
        }

        public boolean isPlaying() {
            return STATE_PLAYING.equals(state);
        }

        public boolean isBuffering() {
            return STATE_BUFFERING.equals(state);
        }

        public boolean isActive() {
            return isPlaying() || isBuffering();
        }
    }

    private static volatile RadioAudioService activeInstance;
    private static volatile PlaybackListener playbackListener;
    private static volatile PlaybackSnapshot lastSnapshot = PlaybackSnapshot.stopped();
    private static final RadioProgramStore PROGRAM_STORE = new RadioProgramStore();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ExoPlayer exoPlayer;
    private MediaSessionCompat mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private Bitmap largeIconBitmap;

    private String currentState = STATE_STOPPED;
    private String currentUrl = "";
    private String baseLiveUrl = "";
    private String currentTrackKey = "";
    private String currentTitle = NOTIFICATION_TITLE;
    private String currentSubtext = DEFAULT_SUBTEXT;
    private String currentMode = "idle";
    private String lastErrorMessage = "";
    private boolean currentIsLive = false;
    private float userVolume = 0.8f;

    private boolean isForeground = false;
    private boolean isPlaybackDesired = false;
    private boolean hasAudioFocus = false;
    private boolean pausedByTransientFocusLoss = false;
    private boolean awaitingInitialSeek = false;
    private long pendingSeekMs = 0L;
    private int consecutiveRetryCount = 0;
    private boolean waitingForNetworkRetry = false;

    private final Runnable retryRunnable = this::performScheduledRetry;
    private final Runnable scheduleBoundaryRunnable = this::performScheduleBoundaryCheck;

    public static void setListener(@Nullable PlaybackListener listener) {
        playbackListener = listener;
    }

    public static boolean isServiceRunning() {
        return activeInstance != null;
    }

    @NonNull
    public static PlaybackSnapshot getCurrentSnapshot() {
        return lastSnapshot;
    }

    public static void syncProgramData(@NonNull Context context, @NonNull JSONObject data) {
        PROGRAM_STORE.updateFromJson(context.getApplicationContext(), data);
        RadioAudioService service = activeInstance;
        if (service != null) {
            service.mainHandler.post(service::scheduleNextBoundaryCheckIfPlaying);
        }
    }

    public static void updateVolumeIfActive(float volume) {
        RadioAudioService service = activeInstance;
        if (service != null) {
            service.mainHandler.post(() -> service.applyVolume(volume));
        }
    }

    public static void updateMetadataIfActive(
            @Nullable String title,
            @Nullable String subtext,
            @Nullable String mode,
            boolean isLive
    ) {
        RadioAudioService service = activeInstance;
        if (service != null) {
            service.mainHandler.post(() -> service.applyMetadataUpdate(title, subtext, mode, isLive));
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        PROGRAM_STORE.loadFromDiskIfNeeded(this);

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();
        initPowerAndWifiLocks();
        initLargeIcon();
        initMediaSession();
        initExoPlayer();
        registerNetworkMonitor();
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent == null) {
            // System restarted sticky service after memory pressure
            if (restorePlaybackAfterRestart()) {
                return START_STICKY;
            }
            ensureForeground();
            stopPlaybackAndService();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (action == null) {
            action = ACTION_PLAY;
        }

        switch (action) {
            case ACTION_PLAY:
                handleActionPlay(intent);
                break;
            case ACTION_PAUSE:
                if (!isForeground) {
                    ensureForeground();
                }
                pausePlayback(true);
                break;
            case ACTION_TOGGLE:
                if (isPlaybackDesired && (STATE_PLAYING.equals(currentState) || STATE_BUFFERING.equals(currentState))) {
                    if (!isForeground) {
                        ensureForeground();
                    }
                    pausePlayback(true);
                } else {
                    handleActionPlay(intent);
                }
                break;
            case ACTION_SET_VOLUME:
                applyVolume(intent.getFloatExtra(EXTRA_VOLUME, userVolume));
                break;
            case ACTION_UPDATE_METADATA:
                applyMetadataUpdate(
                        intent.getStringExtra(EXTRA_TITLE),
                        intent.getStringExtra(EXTRA_SUBTEXT),
                        intent.getStringExtra(EXTRA_MODE),
                        intent.getBooleanExtra(EXTRA_IS_LIVE, currentIsLive)
                );
                break;
            case ACTION_STOP:
            default:
                if (!isForeground) {
                    ensureForeground();
                }
                stopPlaybackAndService();
                return START_NOT_STICKY;
        }

        return START_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        // Keep foreground radio playing if active; stop cleanly if already paused/stopped
        if (!isPlaybackDesired) {
            stopPlaybackAndService();
        }
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        unregisterNetworkMonitor();
        releaseLocks();
        abandonAudioFocus();

        if (exoPlayer != null) {
            exoPlayer.removeListener(playerListener);
            exoPlayer.release();
            exoPlayer = null;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }

        isForeground = false;
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    private void initPowerAndWifiLocks() {
        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "AlMangaliaRadio::AudioWakeLock"
            );
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wifiManager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifiManager != null) {
            @SuppressWarnings("deprecation")
            int lockMode = WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wifiManager.createWifiLock(
                    lockMode,
                    "AlMangaliaRadio::AudioWifiLock"
            );
            wifiLock.setReferenceCounted(false);
        }
    }

    private void acquireLocks() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire();
            }
        } catch (RuntimeException ignored) {
            // Ignore lock acquisition failures on restricted OEM ROMs
        }
        try {
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (RuntimeException ignored) {
            // Ignore Wi-Fi lock failures
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (RuntimeException ignored) {
            // Ignore double-release
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (RuntimeException ignored) {
            // Ignore double-release
        }
    }

    private void initLargeIcon() {
        try {
            largeIconBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        } catch (Exception ignored) {
            largeIconBitmap = null;
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSessionCompat(this, "AlMangaliaRadioSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                resumeOrReloadFromControls();
            }

            @Override
            public void onPause() {
                pausePlayback(true);
            }

            @Override
            public void onStop() {
                stopPlaybackAndService();
            }
        });
        mediaSession.setActive(false);
    }

    @OptIn(markerClass = UnstableApi.class)
    private void initExoPlayer() {
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent("AlMangaliaRadio/1.0.2 (Android)")
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(20_000);

        DefaultMediaSourceFactory mediaSourceFactory = new DefaultMediaSourceFactory(this)
                .setDataSourceFactory(httpFactory);

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 50_000, 1_500, 3_000)
                .build();

        androidx.media3.common.AudioAttributes exoAudioAttributes =
                new androidx.media3.common.AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                        .build();

        exoPlayer = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(loadControl)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NONE)
                .build();

        // Explicit AudioFocusRequest (API 26+) is owned by RadioAudioService
        exoPlayer.setAudioAttributes(exoAudioAttributes, false);
        exoPlayer.setVolume(userVolume);
        exoPlayer.addListener(playerListener);
    }

    private void handleActionPlay(@NonNull Intent intent) {
        if (intent.hasExtra(EXTRA_VOLUME)) {
            userVolume = clampVolume(intent.getFloatExtra(EXTRA_VOLUME, userVolume));
        }
        String url = intent.getStringExtra(EXTRA_URL);
        if (url == null || url.trim().isEmpty()) {
            // Notification Play button tapped while paused or fallback standby launch
            ensureForeground();
            resumeOrReloadFromControls();
            return;
        }

        String trimmedUrl = url.trim();
        String title = nonEmptyOr(intent.getStringExtra(EXTRA_TITLE), NOTIFICATION_TITLE);
        String mode = nonEmptyOr(intent.getStringExtra(EXTRA_MODE), "live");
        boolean isLive = intent.getBooleanExtra(EXTRA_IS_LIVE, "live".equals(mode));
        String subtext = resolveNotificationSubtext(
                mode,
                title,
                intent.getStringExtra(EXTRA_SUBTEXT),
                isLive
        );
        String trackKey = nonEmptyOr(intent.getStringExtra(EXTRA_TRACK_KEY), trimmedUrl);
        double seekSeconds = intent.getDoubleExtra(EXTRA_SEEK_SECONDS, 0.0);
        boolean forceReload = intent.getBooleanExtra(EXTRA_FORCE_RELOAD, false);

        ensureForeground();

        // Avoid restarting ExoPlayer if already playing/buffering the exact same trackKey
        if (!forceReload
                && isPlaybackDesired
                && trackKey.equals(currentTrackKey)
                && (STATE_PLAYING.equals(currentState) || STATE_BUFFERING.equals(currentState))) {
            applyMetadataUpdate(title, subtext, mode, isLive);
            applyVolume(userVolume);
            return;
        }

        if (isLive) {
            baseLiveUrl = stripCacheBustParam(trimmedUrl);
        } else {
            baseLiveUrl = "";
        }

        startStreamPlayback(
                trimmedUrl,
                title,
                subtext,
                mode,
                trackKey,
                seekSeconds,
                isLive,
                true
        );
    }

    private void startStreamPlayback(
            @NonNull String url,
            @NonNull String title,
            @NonNull String subtext,
            @NonNull String mode,
            @NonNull String trackKey,
            double seekSeconds,
            boolean isLive,
            boolean resetRetryCount
    ) {
        mainHandler.removeCallbacks(retryRunnable);
        mainHandler.removeCallbacks(scheduleBoundaryRunnable);
        waitingForNetworkRetry = false;
        pausedByTransientFocusLoss = false;
        lastErrorMessage = "";

        if (resetRetryCount) {
            consecutiveRetryCount = 0;
        }

        currentUrl = url;
        currentTitle = title;
        currentSubtext = resolveNotificationSubtext(mode, title, subtext, isLive);
        currentMode = mode;
        currentTrackKey = trackKey;
        currentIsLive = isLive;

        if (!requestAudioFocus()) {
            isPlaybackDesired = false;
            releaseLocks();
            if (isForeground) {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
                isForeground = false;
            }
            if (pausedByTransientFocusLoss) {
                // Delayed audio focus (e.g., during phone call) — will auto-start when AUDIOFOCUS_GAIN arrives
                updateStateAndNotify(STATE_BUFFERING, "");
                updateNotification(false);
            } else {
                updateStateAndNotify(STATE_PAUSED, "");
                updateNotification(false);
            }
            return;
        }

        isPlaybackDesired = true;
        acquireLocks();
        ensureForeground();

        if (exoPlayer == null) {
            initExoPlayer();
        }

        exoPlayer.setVolume(userVolume);
        MediaItem mediaItem = MediaItem.fromUri(Uri.parse(url));

        long requestedSeekMs = (!isLive && seekSeconds > 0.5)
                ? Math.round(seekSeconds * 1_000.0)
                : 0L;

        if (requestedSeekMs > 0L) {
            pendingSeekMs = requestedSeekMs;
            awaitingInitialSeek = true;
            exoPlayer.setPlayWhenReady(false);
            exoPlayer.setMediaItem(mediaItem);
            exoPlayer.prepare();
        } else {
            pendingSeekMs = 0L;
            awaitingInitialSeek = false;
            exoPlayer.setMediaItem(mediaItem);
            exoPlayer.prepare();
            exoPlayer.setPlayWhenReady(true);
        }

        mediaSession.setActive(true);
        persistState(true);
        updateStateAndNotify(STATE_BUFFERING, "");
        updateNotification(true);
        scheduleNextBoundaryCheckIfPlaying();
    }

    private void resumeOrReloadFromControls() {
        ensureForeground();

        if (currentIsLive) {
            String targetLive = !baseLiveUrl.isEmpty() ? baseLiveUrl : currentUrl;
            if (!targetLive.isEmpty()) {
                startStreamPlayback(
                        buildCacheBustedUrl(targetLive),
                        currentTitle,
                        DEFAULT_SUBTEXT,
                        "live",
                        "live:" + targetLive,
                        0.0,
                        true,
                        true
                );
                return;
            }
        }

        if (PROGRAM_STORE.hasData()) {
            RadioProgramStore.ResolvedItem resolved = PROGRAM_STORE.resolveNow();
            if (resolved != null) {
                startStreamPlayback(
                        resolved.url,
                        resolved.title,
                        resolved.subtext,
                        resolved.mode,
                        resolved.trackKey,
                        resolved.seekSeconds,
                        resolved.isLive,
                        true
                );
                return;
            }
        }

        if (!currentUrl.isEmpty() && exoPlayer != null) {
            if (!requestAudioFocus()) {
                return;
            }
            isPlaybackDesired = true;
            acquireLocks();
            exoPlayer.setVolume(userVolume);
            if (exoPlayer.getPlaybackState() == Player.STATE_IDLE || exoPlayer.getPlaybackState() == Player.STATE_ENDED) {
                exoPlayer.setMediaItem(MediaItem.fromUri(Uri.parse(currentUrl)));
                exoPlayer.prepare();
            }
            exoPlayer.setPlayWhenReady(true);
            mediaSession.setActive(true);
            persistState(true);
            updateStateAndNotify(
                    exoPlayer.getPlaybackState() == Player.STATE_READY ? STATE_PLAYING : STATE_BUFFERING,
                    ""
            );
            updateNotification(true);
            scheduleNextBoundaryCheckIfPlaying();
        } else {
            stopPlaybackAndService();
        }
    }

    private void pausePlayback(boolean userInitiated) {
        mainHandler.removeCallbacks(retryRunnable);
        mainHandler.removeCallbacks(scheduleBoundaryRunnable);
        waitingForNetworkRetry = false;
        awaitingInitialSeek = false;
        pendingSeekMs = 0L;

        if (userInitiated) {
            pausedByTransientFocusLoss = false;
            abandonAudioFocus();
        }

        isPlaybackDesired = false;
        releaseLocks();

        if (exoPlayer != null) {
            exoPlayer.setPlayWhenReady(false);
        }

        persistState(false);
        updateStateAndNotify(STATE_PAUSED, "");
        updateNotification(false);

        if (isForeground) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
            isForeground = false;
        }
    }

    private void stopPlaybackAndService() {
        mainHandler.removeCallbacksAndMessages(null);
        waitingForNetworkRetry = false;
        awaitingInitialSeek = false;
        pendingSeekMs = 0L;
        pausedByTransientFocusLoss = false;
        isPlaybackDesired = false;

        releaseLocks();
        abandonAudioFocus();

        if (exoPlayer != null) {
            exoPlayer.stop();
            exoPlayer.clearMediaItems();
        }

        if (mediaSession != null) {
            mediaSession.setActive(false);
        }

        persistState(false);
        updateStateAndNotify(STATE_STOPPED, "");

        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID);
        isForeground = false;

        stopSelf();
    }

    private void applyVolume(float nextVolume) {
        userVolume = clampVolume(nextVolume);
        if (exoPlayer != null) {
            exoPlayer.setVolume(userVolume);
        }
        persistVolumeOnly();
        emitCurrentSnapshot();
    }

    private void applyMetadataUpdate(
            @Nullable String title,
            @Nullable String subtext,
            @Nullable String mode,
            boolean isLive
    ) {
        if (title != null && !title.trim().isEmpty()) {
            currentTitle = title.trim();
        }
        if (mode != null && !mode.trim().isEmpty()) {
            currentMode = mode.trim();
        }
        currentIsLive = isLive;
        currentSubtext = resolveNotificationSubtext(currentMode, currentTitle, subtext, isLive);
        updateNotification(isPlaybackDesired);
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) {
            return true;
        }
        if (hasAudioFocus) {
            return true;
        }

        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes focusAttributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();

            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(focusAttributes)
                    .setAcceptsDelayedFocusGain(true)
                    .setWillPauseWhenDucked(false)
                    .setOnAudioFocusChangeListener(audioFocusChangeListener, mainHandler)
                    .build();

            result = audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            @SuppressWarnings("deprecation")
            int legacyResult = audioManager.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
            );
            result = legacyResult;
        }

        if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            hasAudioFocus = true;
            pausedByTransientFocusLoss = false;
            return true;
        }
        if (result == AudioManager.AUDIOFOCUS_REQUEST_DELAYED) {
            hasAudioFocus = false;
            pausedByTransientFocusLoss = true;
            return false;
        }
        hasAudioFocus = false;
        pausedByTransientFocusLoss = false;
        return false;
    }

    private void abandonAudioFocus() {
        if (audioManager == null) {
            hasAudioFocus = false;
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            }
        } else {
            @SuppressWarnings("deprecation")
            int ignored = audioManager.abandonAudioFocus(audioFocusChangeListener);
        }
        hasAudioFocus = false;
    }

    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener =
            new AudioManager.OnAudioFocusChangeListener() {
                @Override
                public void onAudioFocusChange(int focusChange) {
                    switch (focusChange) {
                        case AudioManager.AUDIOFOCUS_GAIN:
                            hasAudioFocus = true;
                            if (exoPlayer != null) {
                                exoPlayer.setVolume(userVolume);
                            }
                            if (pausedByTransientFocusLoss) {
                                pausedByTransientFocusLoss = false;
                                resumeOrReloadFromControls();
                            }
                            break;
                        case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                            if (exoPlayer != null) {
                                exoPlayer.setVolume(Math.max(0.05f, userVolume * 0.25f));
                            }
                            break;
                        case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                            if (isPlaybackDesired) {
                                pausedByTransientFocusLoss = true;
                                pausePlayback(false);
                            }
                            break;
                        case AudioManager.AUDIOFOCUS_LOSS:
                            pausedByTransientFocusLoss = false;
                            hasAudioFocus = false;
                            if (isPlaybackDesired) {
                                pausePlayback(true);
                            }
                            break;
                        default:
                            break;
                    }
                }
            };

    private final Player.Listener playerListener = new Player.Listener() {
        @Override
        public void onPlaybackStateChanged(int playbackState) {
            if (playbackState == Player.STATE_BUFFERING) {
                if (isPlaybackDesired) {
                    updateStateAndNotify(STATE_BUFFERING, "");
                    updateNotification(true);
                }
                return;
            }

            if (playbackState == Player.STATE_READY) {
                if (awaitingInitialSeek && exoPlayer != null) {
                    awaitingInitialSeek = false;
                    long durationMs = exoPlayer.getDuration();
                    if (pendingSeekMs > 500L) {
                        if (durationMs != C.TIME_UNSET && durationMs > 3_000L) {
                            long safeSeekMs = pendingSeekMs < durationMs - 1_500L
                                    ? pendingSeekMs
                                    : pendingSeekMs % Math.max(1_000L, durationMs - 1_000L);
                            exoPlayer.seekTo(Math.max(0L, safeSeekMs));
                        } else if (exoPlayer.isCurrentMediaItemSeekable()) {
                            exoPlayer.seekTo(Math.max(0L, pendingSeekMs));
                        }
                    }
                    pendingSeekMs = 0L;
                    if (isPlaybackDesired) {
                        exoPlayer.setPlayWhenReady(true);
                    }
                }

                if (isPlaybackDesired && exoPlayer != null && exoPlayer.getPlayWhenReady()) {
                    consecutiveRetryCount = 0;
                    waitingForNetworkRetry = false;
                    acquireLocks();
                    updateStateAndNotify(STATE_PLAYING, "");
                    updateNotification(true);
                }
                return;
            }

            if (playbackState == Player.STATE_ENDED) {
                if (!isPlaybackDesired) {
                    return;
                }
                if (currentIsLive) {
                    scheduleRetryWithBackoff(true);
                    return;
                }

                // Immediately chain or loop natively so ExoPlayer never drops foreground or notification
                advanceOnTrackEnded();
            }
        }

        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            if (awaitingInitialSeek) {
                return;
            }
            if (isPlaying && isPlaybackDesired) {
                consecutiveRetryCount = 0;
                waitingForNetworkRetry = false;
                acquireLocks();
                updateStateAndNotify(STATE_PLAYING, "");
                updateNotification(true);
            }
        }

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            if (!playWhenReady
                    && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY
                    && isPlaybackDesired) {
                pausePlayback(true);
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (!isPlaybackDesired) {
                return;
            }

            String message = error.getMessage() != null ? error.getMessage() : "Stream playback error";
            if (currentIsLive) {
                scheduleRetryWithBackoff(true);
                return;
            }

            if (consecutiveRetryCount < MAX_TRACK_AUTO_RETRIES) {
                scheduleRetryWithBackoff(false);
                return;
            }

            if ("filler".equals(currentMode)) {
                RadioProgramStore.ResolvedItem nextFiller =
                        PROGRAM_STORE.resolveNextAfterEnded("filler", currentTrackKey);
                if (nextFiller != null && !nextFiller.trackKey.equals(currentTrackKey)) {
                    startStreamPlayback(
                            nextFiller.url,
                            nextFiller.title,
                            nextFiller.subtext,
                            nextFiller.mode,
                            nextFiller.trackKey,
                            0.0,
                            false,
                            true
                    );
                    return;
                }
            }

            // Keep foreground service & notification active while waiting for network recovery
            waitingForNetworkRetry = true;
            ensureForeground();
            updateStateAndNotify(STATE_ERROR, message);
            updateNotification(true);
            mainHandler.removeCallbacks(retryRunnable);
            mainHandler.postDelayed(retryRunnable, NETWORK_OFFLINE_RECHECK_MS);
        }
    };

    private void scheduleRetryWithBackoff(boolean liveMode) {
        if (!isPlaybackDesired) {
            return;
        }
        int limit = liveMode ? MAX_LIVE_AUTO_RETRIES : MAX_TRACK_AUTO_RETRIES;
        if (consecutiveRetryCount >= limit) {
            waitingForNetworkRetry = true;
            ensureForeground();
            updateStateAndNotify(STATE_ERROR, "Network stream interrupted");
            updateNotification(true);
            mainHandler.removeCallbacks(retryRunnable);
            mainHandler.postDelayed(retryRunnable, NETWORK_OFFLINE_RECHECK_MS);
            return;
        }

        consecutiveRetryCount += 1;
        waitingForNetworkRetry = true;
        long delayMs = Math.min(8_000L, 1_500L * consecutiveRetryCount);
        updateStateAndNotify(STATE_BUFFERING, "");
        updateNotification(true);

        mainHandler.removeCallbacks(retryRunnable);
        mainHandler.postDelayed(retryRunnable, delayMs);
    }

    private void performScheduledRetry() {
        if (!isPlaybackDesired || currentUrl.isEmpty()) {
            return;
        }
        String retryUrl = currentIsLive
                ? buildCacheBustedUrl(!baseLiveUrl.isEmpty() ? baseLiveUrl : currentUrl)
                : currentUrl;
        double seekSec = 0.0;
        if (!currentIsLive && exoPlayer != null && exoPlayer.getCurrentPosition() > 2_000L) {
            seekSec = exoPlayer.getCurrentPosition() / 1_000.0;
        }
        startStreamPlayback(
                retryUrl,
                currentTitle,
                currentSubtext,
                currentMode,
                currentTrackKey,
                seekSec,
                currentIsLive,
                false
        );
    }

    private void advanceOnTrackEnded() {
        if (!isPlaybackDesired || currentIsLive) {
            return;
        }
        RadioProgramStore.ResolvedItem next =
                PROGRAM_STORE.resolveNextAfterEnded(currentMode, currentTrackKey);
        if (next != null) {
            startStreamPlayback(
                    next.url,
                    next.title,
                    next.subtext,
                    next.mode,
                    next.trackKey,
                    next.seekSeconds,
                    next.isLive,
                    true
            );
            return;
        }

        // No active prayer or real admin filler track configured -> enter clean silent standby
        stopPlaybackAndService();
    }

    private void scheduleNextBoundaryCheckIfPlaying() {
        mainHandler.removeCallbacks(scheduleBoundaryRunnable);
        if (!isPlaybackDesired || currentIsLive || !PROGRAM_STORE.hasData()) {
            return;
        }
        long delayMs = PROGRAM_STORE.getMillisUntilNextScheduleBoundary();
        if (delayMs > 0L) {
            mainHandler.postDelayed(scheduleBoundaryRunnable, delayMs + BOUNDARY_JS_GRACE_MS);
        }
    }

    private void performScheduleBoundaryCheck() {
        if (!isPlaybackDesired || currentIsLive || !PROGRAM_STORE.hasData()) {
            return;
        }
        RadioProgramStore.ResolvedItem expected = PROGRAM_STORE.resolveNow();
        if (expected != null && !expected.trackKey.equals(currentTrackKey)) {
            startStreamPlayback(
                    expected.url,
                    expected.title,
                    expected.subtext,
                    expected.mode,
                    expected.trackKey,
                    expected.seekSeconds,
                    expected.isLive,
                    true
            );
        } else {
            scheduleNextBoundaryCheckIfPlaying();
        }
    }

    private void registerNetworkMonitor() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) {
                return;
            }
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    mainHandler.post(() -> {
                        if (isPlaybackDesired && waitingForNetworkRetry) {
                            consecutiveRetryCount = 0;
                            performScheduledRetry();
                        }
                    });
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (RuntimeException ignored) {
            networkCallback = null;
        }
    }

    private void unregisterNetworkMonitor() {
        try {
            if (connectivityManager != null && networkCallback != null) {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            }
        } catch (RuntimeException ignored) {
            // Ignore duplicate unregistration
        }
        networkCallback = null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    NOTIFICATION_TITLE,
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("تشغيل إذاعة راديو المنجلية الأرثوذكسية في الخلفية");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void ensureForeground() {
        Notification notification = buildNotification(isPlaybackDesired || STATE_PLAYING.equals(currentState) || STATE_BUFFERING.equals(currentState));
        int fgsType = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgsType);
        isForeground = true;
    }

    private void updateNotification(boolean activePlayback) {
        updateMediaSessionState(activePlayback);
        Notification notification = buildNotification(activePlayback);
        if (isForeground) {
            try {
                NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, notification);
            } catch (SecurityException ignored) {
                // POST_NOTIFICATIONS denied by user
            }
        } else if (STATE_PAUSED.equals(currentState) || STATE_ERROR.equals(currentState)) {
            try {
                NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, notification);
            } catch (SecurityException ignored) {
                // POST_NOTIFICATIONS denied by user
            }
        }
    }

    private void updateMediaSessionState(boolean activePlayback) {
        if (mediaSession == null) {
            return;
        }

        int pbState;
        if (STATE_PLAYING.equals(currentState)) {
            pbState = PlaybackStateCompat.STATE_PLAYING;
        } else if (STATE_BUFFERING.equals(currentState)) {
            pbState = PlaybackStateCompat.STATE_BUFFERING;
        } else if (STATE_ERROR.equals(currentState)) {
            pbState = PlaybackStateCompat.STATE_ERROR;
        } else if (STATE_PAUSED.equals(currentState)) {
            pbState = PlaybackStateCompat.STATE_PAUSED;
        } else {
            pbState = PlaybackStateCompat.STATE_STOPPED;
        }

        long actions = PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_STOP
                | (activePlayback ? PlaybackStateCompat.ACTION_PAUSE : PlaybackStateCompat.ACTION_PLAY);

        long position = exoPlayer != null ? Math.max(0L, exoPlayer.getCurrentPosition()) : 0L;
        PlaybackStateCompat stateCompat = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(pbState, position, activePlayback ? 1.0f : 0.0f)
                .build();
        mediaSession.setPlaybackState(stateCompat);

        String displaySubtext = currentSubtext == null || currentSubtext.isEmpty()
                ? DEFAULT_SUBTEXT
                : currentSubtext;

        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, NOTIFICATION_TITLE)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, displaySubtext)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, NOTIFICATION_TITLE);
        if (largeIconBitmap != null) {
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, largeIconBitmap);
        }
        mediaSession.setMetadata(metaBuilder.build());
    }

    @NonNull
    private Notification buildNotification(boolean activePlayback) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                100,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent playPauseIntent = createServicePendingIntent(
                activePlayback ? ACTION_PAUSE : ACTION_PLAY,
                activePlayback ? 101 : 102
        );
        PendingIntent stopIntent = createServicePendingIntent(ACTION_STOP, 103);

        NotificationCompat.Action playPauseAction = activePlayback
                ? new NotificationCompat.Action.Builder(
                        R.drawable.ic_media_pause,
                        "إيقاف مؤقت",
                        playPauseIntent
                ).build()
                : new NotificationCompat.Action.Builder(
                        R.drawable.ic_media_play,
                        "تشغيل",
                        playPauseIntent
                ).build();

        NotificationCompat.Action stopAction = new NotificationCompat.Action.Builder(
                R.drawable.ic_media_stop,
                "إيقاف",
                stopIntent
        ).build();

        String displaySubtext = currentSubtext == null || currentSubtext.isEmpty()
                ? DEFAULT_SUBTEXT
                : currentSubtext;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_radio_notification)
                .setContentTitle(NOTIFICATION_TITLE)
                .setContentText(displaySubtext)
                .setContentIntent(contentIntent)
                .setDeleteIntent(stopIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setOngoing(activePlayback)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setShowWhen(false)
                .addAction(playPauseAction)
                .addAction(stopAction);

        if (largeIconBitmap != null) {
            builder.setLargeIcon(largeIconBitmap);
        }

        if (mediaSession != null) {
            builder.setStyle(
                    new MediaStyle()
                            .setMediaSession(mediaSession.getSessionToken())
                            .setShowActionsInCompactView(0, 1)
            );
        }

        return builder.build();
    }

    @NonNull
    private PendingIntent createServicePendingIntent(@NonNull String action, int requestCode) {
        Intent intent = new Intent(this, RadioAudioService.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, requestCode, intent, flags);
        }
        return PendingIntent.getService(this, requestCode, intent, flags);
    }

    private void updateStateAndNotify(@NonNull String newState, @NonNull String errorMessage) {
        currentState = newState;
        lastErrorMessage = errorMessage;
        emitCurrentSnapshot();
    }

    private void emitCurrentSnapshot() {
        PlaybackSnapshot snapshot = buildSnapshot();
        lastSnapshot = snapshot;
        PlaybackListener currentListener = playbackListener;
        if (currentListener != null) {
            currentListener.onPlaybackStateChanged(snapshot);
        }
    }

    @NonNull
    private PlaybackSnapshot buildSnapshot() {
        long positionMs = exoPlayer != null ? Math.max(0L, exoPlayer.getCurrentPosition()) : 0L;
        return new PlaybackSnapshot(
                currentState,
                currentUrl,
                currentTrackKey,
                currentTitle,
                currentSubtext,
                currentMode,
                currentIsLive,
                userVolume,
                positionMs,
                lastErrorMessage
        );
    }

    private boolean restorePlaybackAfterRestart() {
        SharedPreferences prefs = getSharedPreferences(PREFS_STATE, MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_WAS_PLAYING, false)) {
            return false;
        }
        userVolume = clampVolume(prefs.getFloat(KEY_VOLUME, 0.8f));
        currentIsLive = prefs.getBoolean(KEY_IS_LIVE, false);
        baseLiveUrl = prefs.getString(KEY_BASE_URL, "");
        currentTitle = prefs.getString(KEY_TITLE, NOTIFICATION_TITLE);
        currentSubtext = prefs.getString(KEY_SUBTEXT, DEFAULT_SUBTEXT);
        currentMode = prefs.getString(KEY_MODE, "live");
        currentTrackKey = prefs.getString(KEY_TRACK_KEY, "");
        String savedUrl = prefs.getString(KEY_URL, "");

        if (PROGRAM_STORE.hasData()) {
            RadioProgramStore.ResolvedItem resolved = PROGRAM_STORE.resolveNow();
            if (resolved != null) {
                startStreamPlayback(
                        resolved.url,
                        resolved.title,
                        resolved.subtext,
                        resolved.mode,
                        resolved.trackKey,
                        resolved.seekSeconds,
                        resolved.isLive,
                        true
                );
                return true;
            }
        }

        if (savedUrl != null && !savedUrl.isEmpty()) {
            String target = currentIsLive && !baseLiveUrl.isEmpty()
                    ? buildCacheBustedUrl(baseLiveUrl)
                    : savedUrl;
            startStreamPlayback(
                    target,
                    currentTitle,
                    currentSubtext,
                    currentMode,
                    currentTrackKey.isEmpty() ? target : currentTrackKey,
                    0.0,
                    currentIsLive,
                    true
            );
            return true;
        }
        return false;
    }

    private void persistState(boolean playing) {
        getSharedPreferences(PREFS_STATE, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_WAS_PLAYING, playing)
                .putString(KEY_URL, currentUrl)
                .putString(KEY_BASE_URL, baseLiveUrl)
                .putString(KEY_TITLE, currentTitle)
                .putString(KEY_SUBTEXT, currentSubtext)
                .putString(KEY_MODE, currentMode)
                .putString(KEY_TRACK_KEY, currentTrackKey)
                .putBoolean(KEY_IS_LIVE, currentIsLive)
                .putFloat(KEY_VOLUME, userVolume)
                .apply();
    }

    private void persistVolumeOnly() {
        getSharedPreferences(PREFS_STATE, MODE_PRIVATE)
                .edit()
                .putFloat(KEY_VOLUME, userVolume)
                .apply();
    }

    private static float clampVolume(float value) {
        if (Float.isNaN(value)) {
            return 0.8f;
        }
        return Math.max(0.0f, Math.min(1.0f, value));
    }

    @NonNull
    private static String resolveNotificationSubtext(
            @Nullable String mode,
            @Nullable String title,
            @Nullable String explicitSubtext,
            boolean isLive
    ) {
        if ("filler".equals(mode) || "idle".equals(mode)) {
            return FILLER_SUBTEXT;
        }
        if (isLive || "live".equals(mode)) {
            String fromTitle = title == null ? "" : title.trim();
            if (!fromTitle.isEmpty()) {
                return fromTitle;
            }
            String fromExplicit = explicitSubtext == null ? "" : explicitSubtext.trim();
            return fromExplicit.isEmpty() ? DEFAULT_SUBTEXT : fromExplicit;
        }
        String prayerName = title == null ? "" : title.trim();
        if (!prayerName.isEmpty()) {
            return prayerName;
        }
        return RadioProgramStore.buildSubtext(mode, explicitSubtext);
    }

    @NonNull
    private static String nonEmptyOr(@Nullable String candidate, @NonNull String fallback) {
        if (candidate == null) {
            return fallback;
        }
        String trimmed = candidate.trim();
        return trimmed.isEmpty() ? fallback : trimmed;
    }

    @NonNull
    private static String stripCacheBustParam(@NonNull String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (uri.getQueryParameter("t") == null) {
                return rawUrl;
            }
            Uri.Builder builder = uri.buildUpon().clearQuery();
            for (String param : uri.getQueryParameterNames()) {
                if (!"t".equals(param)) {
                    for (String val : uri.getQueryParameters(param)) {
                        builder.appendQueryParameter(param, val);
                    }
                }
            }
            return builder.build().toString();
        } catch (RuntimeException e) {
            return rawUrl;
        }
    }

    @NonNull
    private static String buildCacheBustedUrl(@NonNull String rawUrl) {
        String clean = stripCacheBustParam(rawUrl);
        try {
            return Uri.parse(clean)
                    .buildUpon()
                    .appendQueryParameter("t", String.valueOf(System.currentTimeMillis()))
                    .build()
                    .toString();
        } catch (RuntimeException e) {
            String sep = clean.contains("?") ? "&" : "?";
            return clean + sep + "t=" + System.currentTimeMillis();
        }
    }
}
