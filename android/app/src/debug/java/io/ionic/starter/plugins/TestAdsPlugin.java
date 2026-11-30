package io.ionic.starter.plugins;

import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.HashMap;
import java.util.Map;

@CapacitorPlugin(name = "TestAds")
public class TestAdsPlugin extends Plugin {
    private final Map<String, Slot> slots = new HashMap<>();

    private static class Slot {
        FrameLayout container;
        AdView banner;
        NativeAd nativeAd;
    }

    @PluginMethod
    public void position(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            View web = getBridge().getWebView();
            View content = getActivity().findViewById(android.R.id.content);
            if (!(content instanceof FrameLayout)) {
                call.reject("Unsupported WebView layout");
                return;
            }
            FrameLayout parent = (FrameLayout) content;
            String id = call.getString("id", "");
            boolean visible = call.getBoolean("visible", false);
            Slot slot = slots.get(id);
            if (slot == null && !visible) {
                call.resolve();
                return;
            }
            if (slot == null) {
                slot = new Slot();
                slot.container = new FrameLayout(getContext());
                slots.put(id, slot);
                parent.addView(slot.container);
                loadDemoAd(id, slot, "native".equals(call.getString("format")));
            }
            slot.container.setVisibility(visible ? View.VISIBLE : View.GONE);
            if (visible) {
                double scale = web.getWidth() / Math.max(1d, call.getDouble("viewport", 1d));
                FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                    pixels(call, "width", scale), pixels(call, "height", scale), Gravity.TOP | Gravity.LEFT);
                int[] webLocation = new int[2];
                int[] parentLocation = new int[2];
                web.getLocationInWindow(webLocation);
                parent.getLocationInWindow(parentLocation);
                params.leftMargin = webLocation[0] - parentLocation[0] + pixels(call, "left", scale);
                params.topMargin = webLocation[1] - parentLocation[1] + pixels(call, "top", scale);
                slot.container.setLayoutParams(params);
            }
            call.resolve();
        });
    }

    private int pixels(PluginCall call, String key, double scale) {
        return (int) Math.round(call.getDouble(key, 0d) * scale);
    }

    private void loadDemoAd(String id, Slot slot, boolean nativeFormat) {
        MobileAds.initialize(getContext(), status -> getActivity().runOnUiThread(() -> {
            if (slots.get(id) != slot) return;
            AdRequest request = new AdRequest.Builder().build();
            if (nativeFormat) {
                new AdLoader.Builder(getContext(), "ca-app-pub-3940256099942544/2247696110")
                    .forNativeAd(ad -> {
                        if (slots.get(id) != slot) {
                            ad.destroy();
                            return;
                        }
                        slot.nativeAd = ad;
                        slot.container.addView(createNativeView(ad));
                    })
                    .withAdListener(new AdListener() {
                        @Override public void onAdFailedToLoad(LoadAdError error) {
                            android.util.Log.w("TestAds", "Native demo ad: " + error.getCode());
                        }
                    }).build().loadAd(request);
            } else {
                slot.banner = new AdView(getContext());
                slot.banner.setAdSize(AdSize.BANNER);
                slot.banner.setAdUnitId("ca-app-pub-3940256099942544/6300978111");
                slot.container.addView(slot.banner, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
                slot.banner.loadAd(request);
            }
        }));
    }

    private NativeAdView createNativeView(NativeAd ad) {
        NativeAdView view = new NativeAdView(getContext());
        LinearLayout body = new LinearLayout(getContext());
        body.setOrientation(LinearLayout.VERTICAL);
        int padding = Math.round(8 * getResourcesDensity());
        body.setPadding(padding, padding, padding, padding);
        body.setBackgroundColor(0xfff8f4fa);
        view.addView(body);
        addText(body, "Ad", 12);
        view.setHeadlineView(addText(body, ad.getHeadline(), 16));
        if (ad.getBody() != null) view.setBodyView(addText(body, ad.getBody(), 13));
        if (ad.getCallToAction() != null) view.setCallToActionView(addText(body, ad.getCallToAction(), 14));
        view.setNativeAd(ad);
        return view;
    }

    private float getResourcesDensity() {
        return getContext().getResources().getDisplayMetrics().density;
    }

    private TextView addText(LinearLayout parent, String text, int size) {
        TextView label = new TextView(getContext());
        label.setText(text);
        label.setTextSize(size);
        label.setTextColor(0xff26143a);
        label.setMaxLines(1);
        label.setEllipsize(android.text.TextUtils.TruncateAt.END);
        parent.addView(label);
        return label;
    }

    @PluginMethod
    public void remove(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            removeSlot(call.getString("id", ""));
            call.resolve();
        });
    }

    private void removeSlot(String id) {
        Slot slot = slots.remove(id);
        if (slot == null) return;
        if (slot.banner != null) slot.banner.destroy();
        if (slot.nativeAd != null) slot.nativeAd.destroy();
        if (slot.container.getParent() instanceof FrameLayout) {
            ((FrameLayout) slot.container.getParent()).removeView(slot.container);
        }
    }

    @Override
    protected void handleOnDestroy() {
        for (String id : new java.util.ArrayList<>(slots.keySet())) removeSlot(id);
    }
}
