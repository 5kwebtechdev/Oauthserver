package io.ionic.starter.plugins;

import android.view.Gravity;
import android.os.SystemClock;
import android.widget.ImageView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.nativead.MediaView;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import android.content.pm.ApplicationInfo;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.getcapacitor.JSObject;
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
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions;

import java.util.HashMap;
import java.util.Map;


@CapacitorPlugin(name = "AdMobAds")
public class AdMobAdsPlugin extends Plugin {
    private static String unitFor(String placement) {
        return switch (placement) {
            case "article" -> "ca-app-pub-5862040486310386/6764440543";
            case "learning" -> "ca-app-pub-5862040486310386/9808959170";
            case "masterclass" -> "ca-app-pub-5862040486310386/8908121645";
            case "eduhub" -> "ca-app-pub-5862040486310386/2476902674";
            case "shop" -> "ca-app-pub-5862040486310386/1620658564";
            default -> null;
        };
    }

    private boolean isDebug() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private boolean initializing;
    private boolean ready;
    private final java.util.List<Runnable> waiting = new java.util.ArrayList<>();
    private final java.util.List<Runnable> declined = new java.util.ArrayList<>();
    private InterstitialAd quizAd;
    private long quizLoadedAt;
    private boolean loadingQuiz;
    private long lastQuizShown = -1;
    private boolean rewardedInProgress;
    private final Map<String, Slot> slots = new HashMap<>();

    private static class Slot {
        FrameLayout container;
        AdView banner;
        NativeAd nativeAd;
    }

    private void whenConsented(Runnable action, Runnable unavailable) {
        if (ready && UserMessagingPlatform.getConsentInformation(getContext()).canRequestAds()) {
            action.run();
            return;
        }
        waiting.add(action);
        declined.add(unavailable);
        if (initializing) return;
        initializing = true;
        var info = UserMessagingPlatform.getConsentInformation(getContext());
        info.requestConsentInfoUpdate(getActivity(), new ConsentRequestParameters.Builder().build(),
            () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(getActivity(),
                error -> initializeAds(info.canRequestAds())),
            error -> initializeAds(info.canRequestAds()));
    }

    private void initializeAds(boolean allowed) {
        if (!allowed) {
            waiting.clear();
            var actions = new java.util.ArrayList<>(declined);
            declined.clear();
            initializing = false;
            for (Runnable action : actions) action.run();
            return;
        }
        MobileAds.initialize(getContext(), status -> getActivity().runOnUiThread(() -> {
            ready = true;
            initializing = false;
            var actions = new java.util.ArrayList<>(waiting);
            waiting.clear();
            declined.clear();
            for (Runnable action : actions) action.run();
        }));
    }

    @PluginMethod
    public void prepareQuiz(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (quizAd != null && SystemClock.elapsedRealtime() - quizLoadedAt >= 3_600_000) quizAd = null;
            if (!loadingQuiz && quizAd == null) {
                whenConsented(() -> {
                    if (loadingQuiz || quizAd != null) return;
                    loadingQuiz = true;
                    String unit = isDebug() ? "ca-app-pub-3940256099942544/1033173712"
                        : "ca-app-pub-5862040486310386/6601522509";
                    InterstitialAd.load(getContext(), unit, new AdRequest.Builder().build(),
                        new InterstitialAdLoadCallback() {
                            @Override public void onAdLoaded(InterstitialAd ad) {
                                loadingQuiz = false;
                                quizAd = ad;
                                quizLoadedAt = SystemClock.elapsedRealtime();
                            }
                            @Override public void onAdFailedToLoad(LoadAdError error) {
                                loadingQuiz = false;
                            }
                        });
                }, () -> {});
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void showQuiz(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            long now = SystemClock.elapsedRealtime();
            if (quizAd == null || now - quizLoadedAt >= 3_600_000 || !UserMessagingPlatform.getConsentInformation(getContext()).canRequestAds() ||
                !getActivity().hasWindowFocus() ||
                (lastQuizShown >= 0 && now - lastQuizShown < 180_000)) {
                call.resolve();
                return;
            }
            InterstitialAd ad = quizAd;
            quizAd = null;
            ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                @Override public void onAdShowedFullScreenContent() { lastQuizShown = now; }
                @Override public void onAdDismissedFullScreenContent() { call.resolve(); }
                @Override public void onAdFailedToShowFullScreenContent(AdError error) { call.resolve(); }
            });
            ad.show(getActivity());
        });
    }

    @PluginMethod
    public void rewardedTestAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", isDebug());
        call.resolve(result);
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String claimToken = call.getString("claimToken", "");
            if (!isDebug() && claimToken.isBlank()) {
                call.reject("A reward claim is required.");
                return;
            }
            if (rewardedInProgress) {
                call.reject("A rewarded ad is already in progress.");
                return;
            }
            rewardedInProgress = true;
            whenConsented(() -> {
                String unit = isDebug() ? "ca-app-pub-3940256099942544/5224354917"
                    : "ca-app-pub-5862040486310386/1408879922";
                RewardedAd.load(getContext(), unit, new AdRequest.Builder().build(), new RewardedAdLoadCallback() {
                    @Override public void onAdLoaded(RewardedAd ad) {
                        if (!UserMessagingPlatform.getConsentInformation(getContext()).canRequestAds()
                                || !getActivity().hasWindowFocus()) {
                            rejectRewarded(call, "The ad cannot open right now.");
                            return;
                        }
                        if (!claimToken.isBlank()) {
                            ad.setServerSideVerificationOptions(new ServerSideVerificationOptions.Builder()
                                .setCustomData(claimToken).build());
                        }
                        showLoadedRewarded(call, ad);
                    }

                    @Override public void onAdFailedToLoad(LoadAdError error) {
                        rejectRewarded(call, "No rewarded ad is available right now.");
                    }
                });
            }, () -> rejectRewarded(call, "Ads are unavailable with the current privacy settings."));
        });
    }

    private void showLoadedRewarded(PluginCall call, RewardedAd ad) {
        JSObject result = new JSObject();
        result.put("earned", false);
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                rewardedInProgress = false;
                call.resolve(result);
            }

            @Override public void onAdFailedToShowFullScreenContent(AdError error) {
                rejectRewarded(call, "The ad could not be shown.");
            }
        });
        ad.show(getActivity(), reward -> result.put("earned", true));
    }

    private void rejectRewarded(PluginCall call, String message) {
        rewardedInProgress = false;
        call.reject(message);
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
            String placement = call.getString("placement", "");
            String unit = unitFor(placement);
            if (unit == null) {
                call.reject("Unknown ad placement");
                return;
            }
            Slot slot = slots.get(id);
            if (slot == null && !call.getBoolean("load", visible)) {
                call.resolve();
                return;
            }
            if (slot == null) {
                slot = new Slot();
                slot.container = new FrameLayout(getContext());
                slots.put(id, slot);
                parent.addView(slot.container);
                loadAd(id, slot, unit, !"learning".equals(placement));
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

    private void loadAd(String id, Slot slot, String unit, boolean nativeFormat) {
        whenConsented(() -> {
            if (slots.get(id) != slot) return;
            AdRequest request = new AdRequest.Builder().build();
            if (nativeFormat) {
                new AdLoader.Builder(getContext(), isDebug() ? "ca-app-pub-3940256099942544/2247696110" : unit)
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
                            if (slots.get(id) == slot) {
                                if (isDebug()) android.util.Log.w("AdMobAds", "Ad load failed: " + error.getDomain() + "/" + error.getCode());
                                unavailableSlot(id);
                            }
                        }
                    }).build().loadAd(request);
            } else {
                slot.banner = new AdView(getContext());
                slot.banner.setAdSize(AdSize.BANNER);
                slot.banner.setAdUnitId(isDebug() ? "ca-app-pub-3940256099942544/6300978111" : unit);
                slot.container.addView(slot.banner, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
                slot.banner.setAdListener(new AdListener() {
                    @Override public void onAdFailedToLoad(LoadAdError error) {
                        if (slots.get(id) == slot) {
                                if (isDebug()) android.util.Log.w("AdMobAds", "Ad load failed: " + error.getDomain() + "/" + error.getCode());
                                unavailableSlot(id);
                            }
                    }
                });
                slot.banner.loadAd(request);
            }
        }, () -> {
            if (slots.get(id) == slot) {
                if (isDebug()) android.util.Log.w("AdMobAds", "Consent SDK did not authorize an ad request");
                unavailableSlot(id);
            }
        });
    }

    private void unavailableSlot(String id) {
        removeSlot(id);
        JSObject data = new JSObject();
        data.put("id", id);
        notifyListeners("slotUnavailable", data);
    }

    @PluginMethod
    public void privacyStatus(PluginCall call) {
        boolean required = UserMessagingPlatform.getConsentInformation(getContext())
            .getPrivacyOptionsRequirementStatus() ==
            com.google.android.ump.ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
        JSObject data = new JSObject();
        data.put("required", required);
        call.resolve(data);
    }

    @PluginMethod
    public void showPrivacyOptions(PluginCall call) {
        getActivity().runOnUiThread(() ->
            UserMessagingPlatform.showPrivacyOptionsForm(getActivity(), error -> {
                if (error == null) {
                    quizAd = null;
                    for (String id : new java.util.ArrayList<>(slots.keySet())) unavailableSlot(id);
                    call.resolve();
                } else call.reject(error.getMessage());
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
        if (ad.getMediaContent() != null) {
            MediaView media = new MediaView(getContext());
            media.setImageScaleType(ImageView.ScaleType.FIT_CENTER);
            body.addView(media, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, Math.round(126 * getResourcesDensity())));
            view.setMediaView(media);
            media.setMediaContent(ad.getMediaContent());
        }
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
        waiting.clear();
        declined.clear();
        quizAd = null;
        for (String id : new java.util.ArrayList<>(slots.keySet())) removeSlot(id);
    }
}
