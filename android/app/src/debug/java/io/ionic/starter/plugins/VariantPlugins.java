package io.ionic.starter.plugins;

import com.getcapacitor.BridgeActivity;

public final class VariantPlugins {
    private VariantPlugins() {}

    public static void register(BridgeActivity activity) {
        activity.registerPlugin(AdMobAdsPlugin.class);
    }
}
