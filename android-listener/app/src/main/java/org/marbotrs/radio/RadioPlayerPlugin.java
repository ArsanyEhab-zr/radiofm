package org.marbotrs.radio;

import android.content.Context;
import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor Native Bridge exposing RadioAudioService controls and state synchronization
 * to the web player UI.
 */
@CapacitorPlugin(name = "NativeRadioPlayer")
public class RadioPlayerPlugin extends Plugin {

    private final RadioAudioService.PlaybackListener serviceListener =
            new RadioAudioService.PlaybackListener() {
                @Override
                public void onPlaybackStateChanged(@NonNull RadioAudioService.PlaybackSnapshot snapshot) {
                    if (bridge == null) {
                        return;
                    }
                    bridge.executeOnMainThread(() ->
                            notifyListeners("playbackState", snapshotToJSObject(snapshot), false)
                    );
                }

                @Override
                public void onTrackEnded(@NonNull RadioAudioService.PlaybackSnapshot snapshot) {
                    if (bridge == null) {
                        return;
                    }
                    JSObject payload = new JSObject();
                    payload.put("url", snapshot.url);
                    payload.put("trackKey", snapshot.trackKey);
                    payload.put("mode", snapshot.mode);
                    bridge.executeOnMainThread(() ->
                            notifyListeners("trackEnded", payload, false)
                    );
                }
            };

    @Override
    public void load() {
        super.load();
        RadioAudioService.setListener(serviceListener);
    }

    @Override
    protected void handleOnDestroy() {
        RadioAudioService.setListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url", "");
        String trimmedUrl = url != null ? url.trim() : "";
        if (trimmedUrl.isEmpty()) {
            call.reject("Missing stream URL");
            return;
        }

        Context context = getContext();
        Intent intent = new Intent(context, RadioAudioService.class);
        intent.setAction(RadioAudioService.ACTION_PLAY);
        intent.putExtra(RadioAudioService.EXTRA_URL, trimmedUrl);
        intent.putExtra(RadioAudioService.EXTRA_TRACK_KEY, call.getString("trackKey", trimmedUrl));
        intent.putExtra(RadioAudioService.EXTRA_TITLE, call.getString("title", "راديو المنجلية الأرثوذكسية"));
        intent.putExtra(RadioAudioService.EXTRA_SUBTEXT, call.getString("subtext", RadioProgramStore.LIVE_DEFAULT_SUBTEXT));
        intent.putExtra(RadioAudioService.EXTRA_MODE, call.getString("mode", "live"));
        intent.putExtra(RadioAudioService.EXTRA_SEEK_SECONDS, call.getDouble("seekSeconds", 0.0));
        Double vol = call.getDouble("volume", 0.8);
        intent.putExtra(RadioAudioService.EXTRA_VOLUME, vol != null ? vol.floatValue() : 0.8f);
        intent.putExtra(RadioAudioService.EXTRA_IS_LIVE, Boolean.TRUE.equals(call.getBoolean("isLive", false)));
        intent.putExtra(RadioAudioService.EXTRA_FORCE_RELOAD, Boolean.TRUE.equals(call.getBoolean("forceReload", false)));

        ContextCompat.startForegroundService(context, intent);
        call.resolve(snapshotToJSObject(RadioAudioService.getCurrentSnapshot()));
    }

    @PluginMethod
    public void pause(PluginCall call) {
        if (RadioAudioService.isServiceRunning()) {
            Context context = getContext();
            Intent intent = new Intent(context, RadioAudioService.class);
            intent.setAction(RadioAudioService.ACTION_PAUSE);
            context.startService(intent);
        }
        call.resolve(snapshotToJSObject(RadioAudioService.getCurrentSnapshot()));
    }

    @PluginMethod
    public void togglePlayPause(PluginCall call) {
        RadioAudioService.PlaybackSnapshot current = RadioAudioService.getCurrentSnapshot();
        Context context = getContext();
        Intent intent = new Intent(context, RadioAudioService.class);
        if (current.isActive() && RadioAudioService.isServiceRunning()) {
            intent.setAction(RadioAudioService.ACTION_PAUSE);
            context.startService(intent);
        } else {
            intent.setAction(RadioAudioService.ACTION_PLAY);
            ContextCompat.startForegroundService(context, intent);
        }
        call.resolve(snapshotToJSObject(RadioAudioService.getCurrentSnapshot()));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        if (RadioAudioService.isServiceRunning()) {
            Intent intent = new Intent(context, RadioAudioService.class);
            intent.setAction(RadioAudioService.ACTION_STOP);
            context.startService(intent);
        } else {
            NotificationManagerCompat.from(context).cancel(RadioAudioService.NOTIFICATION_ID);
        }
        call.resolve(snapshotToJSObject(RadioAudioService.getCurrentSnapshot()));
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        Double volume = call.getDouble("volume", 0.8);
        float volFloat = volume != null ? volume.floatValue() : 0.8f;
        RadioAudioService.updateVolumeIfActive(volFloat);
        call.resolve();
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        RadioAudioService.updateMetadataIfActive(
                call.getString("title"),
                call.getString("subtext"),
                call.getString("mode"),
                Boolean.TRUE.equals(call.getBoolean("isLive", false))
        );
        call.resolve();
    }

    @PluginMethod
    public void syncProgramData(PluginCall call) {
        JSObject data = call.getData();
        if (data != null) {
            RadioAudioService.syncProgramData(getContext(), data);
        }
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(snapshotToJSObject(RadioAudioService.getCurrentSnapshot()));
    }

    private static JSObject snapshotToJSObject(@NonNull RadioAudioService.PlaybackSnapshot snapshot) {
        JSObject obj = new JSObject();
        obj.put("state", snapshot.state);
        obj.put("isPlaying", snapshot.isPlaying());
        obj.put("isBuffering", snapshot.isBuffering());
        obj.put("isActive", snapshot.isActive());
        obj.put("url", snapshot.url);
        obj.put("trackKey", snapshot.trackKey);
        obj.put("title", snapshot.title);
        obj.put("subtext", snapshot.subtext);
        obj.put("mode", snapshot.mode);
        obj.put("isLive", snapshot.isLive);
        obj.put("volume", snapshot.volume);
        obj.put("positionMs", snapshot.positionMs);
        obj.put("errorMessage", snapshot.errorMessage);
        return obj;
    }
}
