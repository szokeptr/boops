import Intents
import SwiftUI
import UIKit

/// Boops' share extension, compiled in place of expo-sharing's template by
/// withIosShareExtension.cjs. A bot picked from the share sheet's top row gets a small message
/// sheet; the Boops icon hands the items straight to the app, which asks which bot.
class ShareIntoViewController: UIViewController {
  // Read by T3ShareSuggestionsModule.
  private static let recipientKey = "boops.share-recipient"

  private lazy var loadedItems = Task { [appGroup, extensionContext] in
    await SharedItemLoader(appGroup: appGroup)
      .load(extensionContext?.inputItems as? [NSExtensionItem] ?? [])
  }
  private var message: ShareMessage?
  private let handOffProgress = ShareHandOffProgress()

  // The plugin writes both keys, so a missing one is a broken build.
  private var appGroup: String { Self.infoValue("AppGroupId") }
  private var appScheme: String { Self.infoValue("MainTargetUrlScheme") }

  private static func infoValue(_ key: String) -> String {
    guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String else {
      fatalError("The share extension's Info.plist has no \(key).")
    }
    return value
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    guard let bot = suggestedBot() else {
      return show(ShareHandOffView(progress: handOffProgress, onCancel: { [weak self] in self?.cancel() }))
    }
    let message = ShareMessage(bot: bot)
    self.message = message
    show(
      ShareMessageView(
        message: message,
        onSend: { [weak self] in
          message.isSending = true
          Task {
            message.isSending = await self?.handOff(to: message.bot, note: message.note) == true
          }
        },
        onCancel: { [weak self] in self?.cancel() }
      ))
    Task {
      var shared = await loadedItems.value
      // Shown together with their pictures, so nothing changes size under the reader.
      for index in shared.items.indices {
        shared.items[index].thumbnail = await SharedItemLoader.thumbnail(
          for: shared.items[index], scale: traitCollection.displayScale)
      }
      message.shared = shared
    }
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    guard message == nil else { return }
    Task { handOffProgress.isUnreadable = await !handOff(to: nil, note: "") }
  }

  private func suggestedBot() -> ShareBot? {
    guard let intent = extensionContext?.intent as? INSendMessageIntent,
      let id = intent.conversationIdentifier
    else { return nil }
    return ShareBot.load(id: id, appGroup: appGroup)
  }

  private func cancel() {
    extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
  }

  private func show(_ content: some View) {
    let sheet = UIHostingController(rootView: content)
    addChild(sheet)
    sheet.view.frame = view.bounds
    sheet.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(sheet.view)
    sheet.didMove(toParent: self)
  }

  /// Leaves the items in the App Group and opens Boops, which sends or asks. False when nothing
  /// could be read, which leaves the sheet open to say so.
  private func handOff(to bot: ShareBot?, note: String) async -> Bool {
    let payloads = await loadedItems.value.items.map(\.payload)
    guard !payloads.isEmpty, let defaults = UserDefaults(suiteName: appGroup),
      let encoded = try? JSONEncoder().encode(payloads)
    else { return false }
    let recipient = bot.flatMap { ShareRecipient(bot: $0, note: note).json }
    defaults.set(recipient, forKey: Self.recipientKey)
    defaults.set(encoded, forKey: SHARE_INTO_DEFAULTS_KEY)
    openApp()
    extensionContext?.completeRequest(returningItems: nil)
    return true
  }

  /// Extensions have no public way to open their app, but the responder chain reaches one that can.
  private func openApp() {
    guard let url = URL(string: "\(appScheme)://expo-sharing") else { return }
    var responder: UIResponder? = self
    while let current = responder {
      if let application = current as? UIApplication {
        application.open(url, options: [:], completionHandler: nil)
        return
      }
      responder = current.next
    }
  }
}

/// A bot as the app lists it for Siri; see `IntentBot` in botMessageIntents.ts.
struct ShareBot: Decodable {
  let id: String
  let environmentId: String
  let projectId: String
  let threadId: String
  let name: String
  let avatarFileName: String
  let color: String
  let ink: String
  var avatar: UIImage?

  private enum CodingKeys: CodingKey {
    case id, environmentId, projectId, threadId, name, avatarFileName, color, ink
  }

  private struct List: Decodable {
    let bots: [ShareBot]
  }

  static func load(id: String, appGroup: String) -> ShareBot? {
    guard
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: appGroup),
      let data = try? Data(
        contentsOf: container.appendingPathComponent("bot-message-intents.json")),
      var bot = try? JSONDecoder().decode(List.self, from: data).bots.first(where: { $0.id == id })
    else { return nil }
    let avatar = container.appendingPathComponent("avatars", isDirectory: true)
      .appendingPathComponent(bot.avatarFileName)
    bot.avatar = UIImage(contentsOfFile: avatar.path)
    return bot
  }
}

/// Read by incoming-share-model.ts.
private struct ShareRecipient: Encodable {
  /// Tells two shares of the same thing to the same bot apart.
  let id = UUID().uuidString
  let environmentId: String
  let projectId: String
  let threadId: String
  let botName: String
  let note: String

  init(bot: ShareBot, note: String) {
    environmentId = bot.environmentId
    projectId = bot.projectId
    threadId = bot.threadId
    botName = bot.name
    self.note = note
  }

  var json: String? {
    (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) }
  }
}
