package com.winnerforlife.app;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StudyNotificationPlugin.class);
        registerPlugin(StepCounterPlugin.class);
        registerPlugin(TextSizePlugin.class);
        super.onCreate(savedInstanceState);
        TextSizePlugin.apply(this, getBridge().getWebView());
    }
}
