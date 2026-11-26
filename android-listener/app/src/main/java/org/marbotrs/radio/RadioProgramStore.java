package org.marbotrs.radio;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Stores the latest synced station state, daily prayer schedule, and filler tracks
 * in memory and SharedPreferences so RadioAudioService can seamlessly chain prayers
 * and loop fillers in Africa/Cairo time even when the WebView is backgrounded.
 */
final class RadioProgramStore {
    private static final String PREFS_NAME = "al_mangalia_program_store";
    private static final String KEY_PROGRAM_JSON = "program_json";
    private static final int SECONDS_IN_DAY = 86_400;
    private static final TimeZone CAIRO_TZ = TimeZone.getTimeZone("Africa/Cairo");

    static final String FILLER_SUBTEXT = "ألحان وتسابيح كنسية (بث متواصل)";
    static final String LIVE_DEFAULT_SUBTEXT = "بث مباشر";

    static final class ScheduleItem {
        final String id;
        final String title;
        final String startTime;
        final int startSeconds;
        final int sequenceOrder;
        final String audioUrl;
        final int durationSeconds;
        final boolean isActive;

        ScheduleItem(
                String id,
                String title,
                String startTime,
                int startSeconds,
                int sequenceOrder,
                String audioUrl,
                int durationSeconds,
                boolean isActive
        ) {
            this.id = id;
            this.title = title;
            this.startTime = startTime;
            this.startSeconds = startSeconds;
            this.sequenceOrder = sequenceOrder;
            this.audioUrl = audioUrl;
            this.durationSeconds = durationSeconds;
            this.isActive = isActive;
        }
    }

    static final class ScheduledWindow {
        final ScheduleItem item;
        final int startSeconds;
        final int endSeconds;
        final String groupStartTime;

        ScheduledWindow(
                ScheduleItem item,
                int startSeconds,
                int endSeconds,
                String groupStartTime
        ) {
            this.item = item;
            this.startSeconds = startSeconds;
            this.endSeconds = endSeconds;
            this.groupStartTime = groupStartTime;
        }
    }

    static final class FillerItem {
        final String id;
        final String title;
        final String audioUrl;
        final int durationSeconds;
        final int sortOrder;
        final boolean isActive;

        FillerItem(
                String id,
                String title,
                String audioUrl,
                int durationSeconds,
                int sortOrder,
                boolean isActive
        ) {
            this.id = id;
            this.title = title;
            this.audioUrl = audioUrl;
            this.durationSeconds = durationSeconds;
            this.sortOrder = sortOrder;
            this.isActive = isActive;
        }
    }

    static final class ResolvedItem {
        final String mode;
        final String url;
        final String title;
        final String subtext;
        final String trackKey;
        final double seekSeconds;
        final boolean isLive;

        ResolvedItem(
                String mode,
                String url,
                String title,
                String subtext,
                String trackKey,
                double seekSeconds,
                boolean isLive
        ) {
            this.mode = mode;
            this.url = url;
            this.title = title;
            this.subtext = subtext;
            this.trackKey = trackKey;
            this.seekSeconds = seekSeconds;
            this.isLive = isLive;
        }
    }

    private boolean isLive = false;
    private String liveTitle = "بث مباشر — راديو المنجلية الأرثوذكسية";
    private String liveStreamUrl = "";
    private List<ScheduleItem> schedule = Collections.emptyList();
    private List<FillerItem> fillers = Collections.emptyList();
    private boolean initialized = false;

    synchronized void loadFromDiskIfNeeded(Context context) {
        if (initialized) {
            return;
        }
        initialized = true;
        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_PROGRAM_JSON, null);
        if (saved != null && !saved.isEmpty()) {
            try {
                parseJson(new JSONObject(saved));
            } catch (JSONException ignored) {
                // Ignore corrupted cached payload
            }
        }
    }

    synchronized void updateFromJson(Context context, JSONObject root) {
        if (root == null) {
            return;
        }
        initialized = true;
        parseJson(root);
        SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_PROGRAM_JSON, root.toString()).apply();
    }

    private void parseJson(JSONObject root) {
        JSONObject radioObj = root.optJSONObject("radioState");
        if (radioObj != null) {
            this.isLive = radioObj.optBoolean("is_live", false);
            String title = radioObj.optString("live_title", "").trim();
            this.liveTitle = title.isEmpty()
                    ? "بث مباشر — راديو المنجلية الأرثوذكسية"
                    : title;
            this.liveStreamUrl = radioObj.optString("live_stream_url", "").trim();
        }

        JSONArray schedArray = root.optJSONArray("schedule");
        if (schedArray != null) {
            List<ScheduleItem> parsed = new ArrayList<>();
            for (int i = 0; i < schedArray.length(); i++) {
                JSONObject obj = schedArray.optJSONObject(i);
                if (obj == null) continue;
                String startTime = obj.optString("start_time", "").trim();
                int startSec = parseStartTimeSeconds(startTime);
                if (startSec < 0) continue;
                String id = obj.optString("id", "").trim();
                String title = obj.optString("title", "").trim();
                String audioUrl = obj.optString("audio_url", "").trim();
                if (id.isEmpty() || audioUrl.isEmpty()) continue;
                parsed.add(new ScheduleItem(
                        id,
                        title,
                        startTime,
                        startSec,
                        obj.optInt("sequence_order", 1),
                        audioUrl,
                        obj.optInt("duration_seconds", 60),
                        obj.optBoolean("is_active", true)
                ));
            }
            this.schedule = parsed;
        }

        JSONArray fillerArray = root.optJSONArray("fillerTracks");
        if (fillerArray != null) {
            List<FillerItem> parsed = new ArrayList<>();
            for (int i = 0; i < fillerArray.length(); i++) {
                JSONObject obj = fillerArray.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", "").trim();
                String title = obj.optString("title", "").trim();
                String audioUrl = obj.optString("audio_url", "").trim();
                if (id.isEmpty() || audioUrl.isEmpty()) continue;
                parsed.add(new FillerItem(
                        id,
                        title,
                        audioUrl,
                        obj.optInt("duration_seconds", 60),
                        obj.optInt("sort_order", i + 1),
                        obj.optBoolean("is_active", true)
                ));
            }
            this.fillers = parsed;
        }
    }

    synchronized boolean hasData() {
        return !schedule.isEmpty() || !fillers.isEmpty() || (isLive && !liveStreamUrl.isEmpty());
    }

    synchronized ResolvedItem resolveNow() {
        if (isLive && !liveStreamUrl.isEmpty()) {
            return new ResolvedItem(
                    "live",
                    liveStreamUrl,
                    liveTitle,
                    buildSubtext("live", liveTitle),
                    "live:" + liveStreamUrl,
                    0,
                    true
            );
        }

        int nowSec = getCairoSecondsSinceMidnight();
        List<ScheduledWindow> timeline = buildDailyTimeline();
        for (ScheduledWindow win : timeline) {
            if (nowSec >= win.startSeconds && nowSec < win.endSeconds) {
                return new ResolvedItem(
                        "scheduled",
                        win.item.audioUrl,
                        win.item.title,
                        buildSubtext("scheduled", win.item.title),
                        "scheduled:" + win.item.id + ":" + win.item.audioUrl,
                        Math.max(0, nowSec - win.startSeconds),
                        false
                );
            }
        }

        List<FillerItem> activeFillers = getActiveFillers();
        if (!activeFillers.isEmpty()) {
            long totalDuration = 0;
            for (FillerItem item : activeFillers) {
                totalDuration += Math.max(10, item.durationSeconds);
            }
            long pos = Math.max(0, nowSec) % Math.max(1, totalDuration);
            for (FillerItem item : activeFillers) {
                long dur = Math.max(10, item.durationSeconds);
                if (pos < dur) {
                    return new ResolvedItem(
                            "filler",
                            item.audioUrl,
                            item.title,
                            FILLER_SUBTEXT,
                            "filler:" + item.id + ":" + item.audioUrl,
                            pos,
                            false
                    );
                }
                pos -= dur;
            }
            FillerItem first = activeFillers.get(0);
            return new ResolvedItem(
                    "filler",
                    first.audioUrl,
                    first.title,
                    FILLER_SUBTEXT,
                    "filler:" + first.id + ":" + first.audioUrl,
                    0,
                    false
            );
        }

        return null;
    }

    synchronized ResolvedItem resolveNextAfterEnded(String currentMode, String currentTrackKey) {
        if (isLive && !liveStreamUrl.isEmpty()) {
            return resolveNow();
        }

        if ("scheduled".equals(currentMode) && currentTrackKey != null) {
            String currentId = extractIdFromTrackKey(currentTrackKey, "scheduled:");
            List<ScheduledWindow> timeline = buildDailyTimeline();
            for (int i = 0; i < timeline.size(); i++) {
                ScheduledWindow win = timeline.get(i);
                if (win.item.id.equals(currentId)) {
                    if (i + 1 < timeline.size()) {
                        ScheduledWindow nextWin = timeline.get(i + 1);
                        if (nextWin.groupStartTime.equals(win.groupStartTime)) {
                            return new ResolvedItem(
                                    "scheduled",
                                    nextWin.item.audioUrl,
                                    nextWin.item.title,
                                    buildSubtext("scheduled", nextWin.item.title),
                                    "scheduled:" + nextWin.item.id + ":" + nextWin.item.audioUrl,
                                    0,
                                    false
                            );
                        }
                    }
                    break;
                }
            }
            return resolveNow();
        }

        if ("filler".equals(currentMode)) {
            ResolvedItem currentNow = resolveNow();
            if (currentNow != null && !"filler".equals(currentNow.mode)) {
                return currentNow;
            }
            List<FillerItem> activeFillers = getActiveFillers();
            if (!activeFillers.isEmpty()) {
                String currentId = extractIdFromTrackKey(currentTrackKey, "filler:");
                int currentIndex = -1;
                for (int i = 0; i < activeFillers.size(); i++) {
                    if (activeFillers.get(i).id.equals(currentId)) {
                        currentIndex = i;
                        break;
                    }
                }
                int nextIndex = currentIndex == -1 ? 0 : (currentIndex + 1) % activeFillers.size();
                FillerItem next = activeFillers.get(nextIndex);
                return new ResolvedItem(
                        "filler",
                        next.audioUrl,
                        next.title,
                        FILLER_SUBTEXT,
                        "filler:" + next.id + ":" + next.audioUrl,
                        0,
                        false
                );
            }
        }

        return resolveNow();
    }

    synchronized long getMillisUntilNextScheduleBoundary() {
        List<ScheduledWindow> timeline = buildDailyTimeline();
        if (timeline.isEmpty()) {
            return -1L;
        }
        Calendar cal = Calendar.getInstance(CAIRO_TZ);
        int nowSec = cal.get(Calendar.HOUR_OF_DAY) * 3600
                + cal.get(Calendar.MINUTE) * 60
                + cal.get(Calendar.SECOND);
        int nowMs = cal.get(Calendar.MILLISECOND);

        List<Integer> groupStarts = new ArrayList<>();
        String lastGroup = null;
        for (ScheduledWindow win : timeline) {
            if (!win.groupStartTime.equals(lastGroup)) {
                lastGroup = win.groupStartTime;
                groupStarts.add(win.startSeconds);
            }
        }
        if (groupStarts.isEmpty()) {
            return -1L;
        }

        for (int startSec : groupStarts) {
            if (startSec > nowSec) {
                long deltaSec = startSec - nowSec;
                return Math.max(1_000L, deltaSec * 1_000L - nowMs);
            }
        }

        int firstTomorrow = groupStarts.get(0);
        long deltaSec = (SECONDS_IN_DAY - nowSec) + firstTomorrow;
        return Math.max(1_000L, deltaSec * 1_000L - nowMs);
    }

    private List<ScheduledWindow> buildDailyTimeline() {
        List<ScheduleItem> active = new ArrayList<>();
        for (ScheduleItem item : schedule) {
            if (item.isActive && !item.audioUrl.isEmpty() && item.startSeconds >= 0) {
                active.add(item);
            }
        }
        Collections.sort(active, new Comparator<ScheduleItem>() {
            @Override
            public int compare(ScheduleItem a, ScheduleItem b) {
                int timeDiff = Integer.compare(a.startSeconds, b.startSeconds);
                if (timeDiff != 0) return timeDiff;
                int seqDiff = Integer.compare(a.sequenceOrder, b.sequenceOrder);
                if (seqDiff != 0) return seqDiff;
                return a.id.compareTo(b.id);
            }
        });

        List<List<ScheduleItem>> groups = new ArrayList<>();
        for (ScheduleItem item : active) {
            if (groups.isEmpty()
                    || !groups.get(groups.size() - 1).get(0).startTime.equals(item.startTime)) {
                List<ScheduleItem> group = new ArrayList<>();
                group.add(item);
                groups.add(group);
            } else {
                groups.get(groups.size() - 1).add(item);
            }
        }

        List<ScheduledWindow> windows = new ArrayList<>();
        for (int g = 0; g < groups.size(); g++) {
            List<ScheduleItem> group = groups.get(g);
            int groupStartSec = group.get(0).startSeconds;
            int nextGroupStartSec = (g + 1 < groups.size())
                    ? groups.get(g + 1).get(0).startSeconds
                    : SECONDS_IN_DAY;
            int cursor = groupStartSec;
            for (ScheduleItem item : group) {
                if (cursor >= nextGroupStartSec) break;
                int duration = Math.max(10, item.durationSeconds);
                int endSec = Math.min(cursor + duration, nextGroupStartSec);
                windows.add(new ScheduledWindow(item, cursor, endSec, item.startTime));
                cursor = endSec;
            }
        }
        return windows;
    }

    private List<FillerItem> getActiveFillers() {
        List<FillerItem> active = new ArrayList<>();
        for (FillerItem item : fillers) {
            if (item.isActive && !item.audioUrl.isEmpty()) {
                active.add(item);
            }
        }
        Collections.sort(active, new Comparator<FillerItem>() {
            @Override
            public int compare(FillerItem a, FillerItem b) {
                int orderDiff = Integer.compare(a.sortOrder, b.sortOrder);
                if (orderDiff != 0) return orderDiff;
                return a.id.compareTo(b.id);
            }
        });
        return active;
    }

    private static int getCairoSecondsSinceMidnight() {
        Calendar cal = Calendar.getInstance(CAIRO_TZ);
        return cal.get(Calendar.HOUR_OF_DAY) * 3600
                + cal.get(Calendar.MINUTE) * 60
                + cal.get(Calendar.SECOND);
    }

    private static int parseStartTimeSeconds(String hhmm) {
        if (hhmm == null || hhmm.length() != 5 || hhmm.charAt(2) != ':') {
            return -1;
        }
        try {
            int hh = Integer.parseInt(hhmm.substring(0, 2));
            int mm = Integer.parseInt(hhmm.substring(3, 5));
            if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
                return -1;
            }
            return hh * 3600 + mm * 60;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static String extractIdFromTrackKey(String trackKey, String prefix) {
        if (trackKey == null || !trackKey.startsWith(prefix)) {
            return "";
        }
        String rest = trackKey.substring(prefix.length());
        int colon = rest.indexOf(':');
        return colon > 0 ? rest.substring(0, colon) : rest;
    }

    static String buildSubtext(String mode, String trackTitle) {
        if ("filler".equals(mode) || "idle".equals(mode)) {
            return FILLER_SUBTEXT;
        }
        String clean = trackTitle == null ? "" : trackTitle.trim();
        if (clean.isEmpty()) {
            return LIVE_DEFAULT_SUBTEXT;
        }
        return clean;
    }
}
