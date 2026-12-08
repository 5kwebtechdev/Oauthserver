import FirebaseCore
import FirebaseMessaging
import UIKit
import Capacitor
import UserNotifications
import WebKit

// Keep existing URL paths and MIME types when identical images share one file.
private struct BundledMediaRouter: Capacitor.Router {
    private struct Manifest: Decodable {
        let entries: [String: String]
    }

    private var fallback = CapacitorRouter()
    private var aliases: [String: String] = [:]
    var basePath: String {
        get { fallback.basePath }
        set {
            fallback.basePath = newValue
            let url = URL(fileURLWithPath: newValue).appendingPathComponent("_superme-ios-media.json")
            aliases = (try? JSONDecoder().decode(Manifest.self, from: Data(contentsOf: url)))?.entries ?? [:]
        }
    }

    func route(for path: String) -> String {
        guard let asset = aliases[path], asset.hasPrefix("assets/"),
              (path as NSString).pathExtension.lowercased() == (asset as NSString).pathExtension.lowercased()
        else { return fallback.route(for: path) }
        return basePath + "/" + asset
    }
}

@objc(SuperMeBridgeViewController)
final class SuperMeBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(ReelYoutubePlayerPlugin())
    }

    override func router() -> Capacitor.Router {
        BundledMediaRouter()
    }
}

@objc(ReelYoutubePlayerPlugin)
final class ReelYoutubePlayerPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ReelYoutubePlayerPlugin"
    let jsName = "ReelYoutubePlayer"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)].compactMap { $0 }

    @objc func open(_ call: CAPPluginCall) {
        guard let videoID = call.getString("videoId"),
              videoID.range(of: "^[A-Za-z0-9_-]{11}$", options: .regularExpression) != nil,
              let bundleID = Bundle.main.bundleIdentifier,
              let url = URL(string: "https://www.youtube.com/embed/\(videoID)?autoplay=1&playsinline=1&rel=0")
        else {
            call.reject("Invalid YouTube player configuration")
            return
        }

        var request = URLRequest(url: url)
        request.setValue("https://\(bundleID.lowercased())", forHTTPHeaderField: "Referer")
        let playerRequest = request

        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController, presenter.presentedViewController == nil else {
                call.reject("The YouTube player could not be opened")
                return
            }

            let player = ReelYoutubeViewController()
            let navigation = UINavigationController(rootViewController: player)
            navigation.modalPresentationStyle = .fullScreen
            presenter.present(navigation, animated: true) {
                player.webView.load(playerRequest)
                call.resolve()
            }
        }
    }
}

private final class ReelYoutubeViewController: UIViewController {
    let webView: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        return WKWebView(frame: .zero, configuration: configuration)
    }()

    override func loadView() {
        view = webView
        title = "Reel"
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            barButtonSystemItem: .close, target: self, action: #selector(close)
        )
    }

    @objc private func close() {
        webView.stopLoading()
        dismiss(animated: true)
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        FirebaseApp.configure()
        // Add only our categories without replacing existing notification actions.
        let notifications = UNUserNotificationCenter.current()
        notifications.getNotificationCategories { existing in
            var categories = existing
            for identifier in ["BIRTHDAY_SELF", "CHILD_BIRTHDAY_PARENT"] {
                if !categories.contains(where: { $0.identifier == identifier }) {
                    categories.insert(UNNotificationCategory(identifier: identifier,
                        actions: [], intentIdentifiers: [], options: []))
                }
            }
            notifications.setNotificationCategories(categories)
        }
        return true
    }

    // ─────────────────────────────────────────────────────────────────────────
    // APNs token forwarding
    //
    // Firebase swizzling is disabled (FirebaseAppDelegateProxyEnabled = NO).
    // We manually set the APNs token on Messaging so Firebase can exchange it
    // for an FCM token. ApplicationDelegateProxy does NOT expose these APNs
    // methods — only URL/Universal Link methods are forwarded through it.
    // ─────────────────────────────────────────────────────────────────────────

    func application(_ application: UIApplication,
                     didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Messaging.messaging().apnsToken = deviceToken
        // Forward the token to Capacitor Firebase Messaging. Firebase's
        // delegate proxy is disabled in Info.plist, so the plugin cannot
        // observe this callback automatically.
        NotificationCenter.default.post(
            name: .capacitorDidRegisterForRemoteNotifications,
            object: deviceToken
        )
    }

    func application(_ application: UIApplication,
                     didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("[APNs] Registration failed: \(error.localizedDescription)")
        NotificationCenter.default.post(
            name: .capacitorDidFailToRegisterForRemoteNotifications,
            object: error
        )
    }

    // Delivers background remote notifications to the app.
    func application(_ application: UIApplication,
                     didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        NotificationCenter.default.post(
            name: Notification.Name("didReceiveRemoteNotification"),
            object: completionHandler,
            userInfo: userInfo
        )
        completionHandler(.newData)
    }

    // ─────────────────────────────────────────────────────────────────────────
    // URL / Universal Link handling (Capacitor deep-link support)
    // ─────────────────────────────────────────────────────────────────────────

    func application(_ app: UIApplication,
                     open url: URL,
                     options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication,
                     continue userActivity: NSUserActivity,
                     restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application,
            continue: userActivity,
            restorationHandler: restorationHandler)
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Standard lifecycle stubs
    // ─────────────────────────────────────────────────────────────────────────

    func applicationWillResignActive(_ application: UIApplication) {}
    func applicationDidEnterBackground(_ application: UIApplication) {}
    func applicationWillEnterForeground(_ application: UIApplication) {}
    func applicationDidBecomeActive(_ application: UIApplication) {}
    func applicationWillTerminate(_ application: UIApplication) {}
}
