package com.winnerforlife.app;

import android.content.Context;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Text size of the app on its own: by default the WebView follows the phone's font size; here it can be set apart
 * (a phone set very large can leave the app too big to lay out). Nothing is changed until the user picks a size.
 */
@CapacitorPlugin(name = "TextSize")
public class TextSizePlugin extends Plugin {
    private static final String PREFS = "wfl_display";
    private static final String ZOOM = "textZoom";

    /** Applies the saved size, if any. Called once the WebView exists. */
    static void apply(Context context, WebView web) {
        int saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(ZOOM, 0);
        if (saved > 0) web.getSettings().setTextZoom(saved);
    }

    private int system() {
        return Math.round(getContext().getResources().getConfiguration().fontScale * 100);
    }

    private JSObject state() {
        int saved = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(ZOOM, 0);
        JSObject out = new JSObject();
        out.put("system", system());
        out.put("percent", saved > 0 ? saved : system());
        out.put("custom", saved > 0);
        return out;
    }

    @PluginMethod
    public void get(PluginCall call) {
        call.resolve(state());
    }

    /** percent 0 goes back to the phone's own setting. */
    @PluginMethod
    public void set(PluginCall call) {
        int percent = call.getInt("percent", 0);
        if (percent != 0) percent = Math.max(60, Math.min(200, percent));
        final int chosen = percent;
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(ZOOM, chosen).apply();
        getActivity().runOnUiThread(() -> {
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setTextZoom(chosen > 0 ? chosen : system());
            call.resolve(state());
        });
    }
}
