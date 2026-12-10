import SwiftUI

@main
struct BoopsWatchApp: App {
  @StateObject private var store = WatchStore()
  @StateObject private var call = CallSession()

  var body: some Scene {
    WindowGroup {
      NavigationStack {
        BotListView()
      }
      .environmentObject(store)
      .environmentObject(call)
    }
  }
}
