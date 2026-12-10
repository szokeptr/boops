import ExpoModulesCore
import WatchConnectivity

/// The watch app reaches the server without the phone, so the phone only hands it the latest
/// environments and credentials. Application context keeps just the newest payload, which is
/// all the watch needs.
public final class T3WatchBridgeModule: Module {
  private let delegate = SessionDelegate()

  public func definition() -> ModuleDefinition {
    Name("T3WatchBridge")

    OnCreate {
      guard WCSession.isSupported() else { return }
      WCSession.default.delegate = self.delegate
      WCSession.default.activate()
    }

    Function("isSupported") { () -> Bool in
      guard WCSession.isSupported() else { return false }
      let session = WCSession.default
      return session.activationState == .activated && session.isPaired && session.isWatchAppInstalled
    }

    AsyncFunction("updateContext") { (json: String) in
      guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
      try WCSession.default.updateApplicationContext(["payload": json])
    }
  }
}

private final class SessionDelegate: NSObject, WCSessionDelegate {
  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {}

  func sessionDidBecomeInactive(_ session: WCSession) {}

  // Switching to another paired watch deactivates the session; reactivate for the new one.
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }
}
