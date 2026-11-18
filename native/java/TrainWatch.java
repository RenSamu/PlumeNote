package app.plume.notes;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Calendar;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Alertes de retard de train, appli fermée.
 * L'appli dépose la liste des trajets surveillés (JSON) ; toutes les ~15 minutes, une tâche WorkManager
 * interroge transport.opendata.ch pour les trajets dont la fenêtre horaire est ouverte et notifie un retard.
 * Android peut décaler la tâche (économie d'énergie) : l'alerte est fiable à quelques minutes près, pas à la seconde.
 */
public class TrainWatch {
    static final String PREFS = "plume_trainwatch";
    static final String KEY_CFG = "cfg";
    static final String KEY_SENT = "sent";
    static final String CHANNEL = "plume_trains";
    static final String WORK = "plume-train-watch";
    private static final int WINDOW_BEFORE = 45; // minutes avant l'heure habituelle
    private static final int WINDOW_AFTER = 45;

    /** Enregistre la configuration et (dés)active la tâche périodique. */
    static void configure(Context ctx, String json) {
        int n = 0;
        try {
            n = new JSONArray(json).length();
        } catch (Exception e) {
            json = "[]";
        }
        SharedPreferences.Editor ed = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_CFG, json);
        if (n == 0) ed.remove(KEY_SENT);
        ed.apply();
        WorkManager wm = WorkManager.getInstance(ctx);
        if (n == 0) {
            wm.cancelUniqueWork(WORK);
            return;
        }
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(Worker0.class, 15, TimeUnit.MINUTES).setConstraints(net).build();
        wm.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** La tâche périodique. */
    public static class Worker0 extends Worker {
        public Worker0(@NonNull Context context, @NonNull WorkerParameters params) {
            super(context, params);
        }

        @NonNull
        @Override
        public Result doWork() {
            try {
                check(getApplicationContext(), false);
            } catch (Throwable t) {
                // Une erreur réseau ne doit jamais relancer la tâche en boucle : on réessaie au prochain passage.
            }
            return Result.success();
        }
    }

    private static int minutesOf(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0].trim()) * 60 + Integer.parseInt(p[1].trim());
        } catch (Exception e) {
            return -1;
        }
    }

    private static boolean dayMatches(JSONArray days, int isoDay) {
        if (days == null || days.length() == 0) return true;
        for (int i = 0; i < days.length(); i++) if (days.optInt(i, -1) == isoDay) return true;
        return false;
    }

    private static String fetch(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/json");
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null && sb.length() < 400000) sb.append(line);
            r.close();
            return sb.toString();
        } finally {
            c.disconnect();
        }
    }

    private static String enc(String s) throws Exception {
        return URLEncoder.encode(s, "UTF-8");
    }

    /**
     * Vérifie les trajets. `force` : ignore la fenêtre horaire et l'anti-doublon et notifie toujours le prochain départ (test).
     * Retourne un court compte rendu.
     */
    static String check(Context ctx, boolean force) throws Exception {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray cfg = new JSONArray(sp.getString(KEY_CFG, "[]"));
        if (cfg.length() == 0) return "Aucun trajet surveillé.";
        JSONObject sent = new JSONObject(sp.getString(KEY_SENT, "{}"));

        Calendar now = Calendar.getInstance();
        int dow = now.get(Calendar.DAY_OF_WEEK); // dimanche = 1
        int isoDay = dow == Calendar.SUNDAY ? 7 : dow - 1;
        int nowMin = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        String today = String.format(Locale.US, "%04d-%02d-%02d", now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH));

        // Oublie les alertes des jours précédents.
        Iterator<String> keys = sent.keys();
        java.util.ArrayList<String> old = new java.util.ArrayList<String>();
        while (keys.hasNext()) {
            String k = keys.next();
            if (!k.startsWith(today)) old.add(k);
        }
        for (String k : old) sent.remove(k);

        int checked = 0, notified = 0;
        String summary = "";
        for (int i = 0; i < cfg.length(); i++) {
            JSONObject r = cfg.getJSONObject(i);
            String from = r.optString("from", "");
            String to = r.optString("to", "");
            int at = minutesOf(r.optString("at", ""));
            int threshold = Math.max(1, r.optInt("min", 5));
            if (from.isEmpty() || to.isEmpty() || at < 0) continue;
            if (!force) {
                if (!dayMatches(r.optJSONArray("days"), isoDay)) continue;
                if (nowMin < at - WINDOW_BEFORE || nowMin > at + WINDOW_AFTER) continue;
            }
            int queryMin = force ? nowMin : Math.max(0, at - 10);
            String url = "https://transport.opendata.ch/v1/connections?from=" + enc(from) + "&to=" + enc(to)
                + "&date=" + today + "&time=" + String.format(Locale.US, "%02d:%02d", queryMin / 60, queryMin % 60) + "&limit=3";
            JSONArray cons = new JSONObject(fetch(url)).optJSONArray("connections");
            checked++;
            if (cons == null || cons.length() == 0) continue;

            StringBuilder lines = new StringBuilder();
            boolean fresh = false;
            int shown = 0;
            for (int k = 0; k < cons.length() && shown < 3; k++) {
                JSONObject f = cons.getJSONObject(k).optJSONObject("from");
                if (f == null) continue;
                String dep = f.optString("departure", "");
                if (dep.length() < 16) continue;
                int delay = f.isNull("delay") ? 0 : f.optInt("delay", 0);
                if (!force && delay < threshold) continue;
                String platform = f.isNull("platform") ? "" : f.optString("platform", "");
                String key = today + "|" + from + "|" + to + "|" + dep;
                int last = sent.optInt(key, -1);
                if (force || last < 0 || delay - last >= 2) fresh = true;
                sent.put(key, delay);
                if (lines.length() > 0) lines.append("\n");
                lines.append(dep.substring(11, 16)).append(delay > 0 ? " · +" + delay + " min" : " · à l'heure");
                if (!platform.isEmpty()) lines.append(" · voie ").append(platform);
                shown++;
            }
            if (shown > 0 && (fresh || force)) {
                notifyDelay(ctx, from, to, lines.toString(), force);
                notified++;
                summary += from + " → " + to + " : " + lines.toString().split("\n")[0] + "\n";
            }
        }
        if (!force) sp.edit().putString(KEY_SENT, sent.toString()).apply();
        return "Trajets vérifiés : " + checked + ", alertes envoyées : " + notified + (summary.isEmpty() ? "" : "\n" + summary.trim());
    }

    @SuppressLint("MissingPermission")
    private static void notifyDelay(Context ctx, String from, String to, String text, boolean test) {
        NotificationManagerCompat nmc = NotificationManagerCompat.from(ctx);
        if (!nmc.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Retards de train", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Prévient d'un retard sur vos trajets surveillés");
                nm.createNotificationChannel(ch);
            }
        }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("plume://briefing"));
        i.setPackage(ctx.getPackageName());
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(ctx, 4242, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        int icon = ctx.getResources().getIdentifier("ic_stat_plume", "drawable", ctx.getPackageName());
        if (icon == 0) icon = ctx.getApplicationInfo().icon;
        String title = (test ? "Test · " : "Retard · ") + from + " → " + to;
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(icon)
            .setColor(0xFFF2A33A)
            .setContentTitle(title)
            .setContentText(text.split("\n")[0])
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi);
        nmc.notify(("train|" + from + "|" + to).hashCode(), b.build());
    }
}
