import UIKit
import WebKit
import Capacitor

// UIScene 対応（iOS 27 の SDK でビルドしたアプリは、これが無いと UIKit に起動直後に止められる）。
// 画面の生成は Info.plist の UISceneStoryboardFile（Main）に任せ、ここでは起動画面を残すこと（LaunchCover）と、URL や Universal Link を Capacitor に渡すことだけをする。
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let launchCover = LaunchCover()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        launchCover.put(on: window?.rootViewController)
        for context in connectionOptions.urlContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: [:])
        }
        for activity in connectionOptions.userActivities {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: [:])
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}

// 起動画面（LaunchScreen）と同じ絵をアプリの画面に重ねておき、ホームが描けたら薄く消す（docs #0015）。
// iOS の起動画面は、アプリの最初の1コマが出ると消える。そのとき中身（WebView）はまだ空なので、何もしないと無地の紺の画面がはさまる。
// 最初の1コマに間に合うように、画面が出る前（willConnectTo）に重ねる。あとから足すと、絵が一度消えて、またたいて見える。
// 消すのは、index.html の launchDone() の合図が届いたとき。届かないときは 15秒で消す（絵が残って、アプリが使えなくなるのを防ぐ）。
final class LaunchCover: NSObject, WKScriptMessageHandler {
    private static let signal = "launchDone"
    private static let limit: TimeInterval = 15
    private var cover: UIView?

    func put(on root: UIViewController?) {
        guard let screen = root as? CAPBridgeViewController, let base = screen.view, let webView = screen.webView,
              let picture = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view else { return }
        picture.translatesAutoresizingMaskIntoConstraints = false
        picture.isUserInteractionEnabled = true   // 絵が出ているあいだは、下の画面を押させない
        base.addSubview(picture)
        NSLayoutConstraint.activate([
            picture.topAnchor.constraint(equalTo: base.topAnchor),
            picture.bottomAnchor.constraint(equalTo: base.bottomAnchor),
            picture.leadingAnchor.constraint(equalTo: base.leadingAnchor),
            picture.trailingAnchor.constraint(equalTo: base.trailingAnchor)
        ])
        cover = picture
        webView.configuration.userContentController.add(self, name: LaunchCover.signal)
        DispatchQueue.main.asyncAfter(deadline: .now() + LaunchCover.limit) { [weak self] in self?.lift() }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        lift()
    }

    private func lift() {
        guard let picture = cover else { return }
        cover = nil
        picture.isUserInteractionEnabled = false
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.2,
                       animations: { picture.alpha = 0 },
                       completion: { _ in picture.removeFromSuperview() })
    }
}
