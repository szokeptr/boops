import ExpoModulesCore
import Intents
import UIKit

/// One message to a bot. iOS ranks the bots it suggests by how recent and frequent these are.
struct ShareSuggestion: Record {
  /// The bot's key, which the share extension looks up; see shareSuggestions.ts.
  @Field var id = ""
  @Field var name = ""
  @Field var avatar: URL?
  /// Milliseconds since 1970.
  @Field var sentAt = 0.0
}

/// The bots in the share sheet's top row, and the bot picked there on its way back to JS.
public final class T3ShareSuggestionsModule: Module {
  // Written by plugins/share-extension/ShareIntoViewController.swift.
  private static let recipientKey = "boops.share-recipient"

  private var sharedDefaults: UserDefaults? {
    (Bundle.main.object(forInfoDictionaryKey: "BoopsAppGroup") as? String)
      .flatMap(UserDefaults.init(suiteName:))
  }

  public func definition() -> ModuleDefinition {
    Name("T3ShareSuggestions")

    AsyncFunction("donate") { (suggestion: ShareSuggestion) async throws in
      try await Self.interaction(for: suggestion).donate()
    }

    AsyncFunction("remove") { (id: String) async throws in
      try await INInteraction.delete(with: id)
    }

    AsyncFunction("removeAll") { () async throws in
      try await INInteraction.deleteAll()
    }

    /// Puts a transparent picture on a plain background, as iOS shows contact photos.
    AsyncFunction("fillBackground") { (picture: URL, color: UIColor) throws in
      guard let image = UIImage(contentsOfFile: picture.path) else {
        throw UnreadablePictureException()
      }
      let format = UIGraphicsImageRendererFormat()
      format.scale = image.scale
      format.opaque = true
      let bounds = CGRect(origin: .zero, size: image.size)
      let filled = UIGraphicsImageRenderer(size: image.size, format: format).pngData { context in
        color.setFill()
        context.fill(bounds)
        image.draw(in: bounds)
      }
      try filled.write(to: picture, options: .atomic)
    }

    Function("sharedRecipient") { () -> String? in
      self.sharedDefaults?.string(forKey: Self.recipientKey)
    }

    Function("clearSharedRecipient") {
      self.sharedDefaults?.removeObject(forKey: Self.recipientKey)
    }
  }

  private static func interaction(for suggestion: ShareSuggestion) -> INInteraction {
    let image = suggestion.avatar
      .flatMap { try? Data(contentsOf: $0) }
      .map(INImage.init(imageData:))
    let bot = INPerson(
      personHandle: INPersonHandle(value: suggestion.id, type: .unknown),
      nameComponents: nil,
      displayName: suggestion.name,
      image: image,
      contactIdentifier: nil,
      customIdentifier: suggestion.id
    )
    let intent = INSendMessageIntent(
      recipients: [bot],
      outgoingMessageType: .outgoingMessageText,
      content: nil,
      speakableGroupName: INSpeakableString(spokenPhrase: suggestion.name),
      conversationIdentifier: suggestion.id,
      serviceName: nil,
      sender: nil,
      attachments: nil
    )
    if let image {
      intent.setImage(image, forParameterNamed: \.speakableGroupName)
    }
    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .outgoing
    interaction.dateInterval = DateInterval(
      start: Date(timeIntervalSince1970: suggestion.sentAt / 1000), duration: 0)
    // Removing a bot deletes its whole group, notifications' donations included.
    interaction.groupIdentifier = suggestion.id
    return interaction
  }
}

private final class UnreadablePictureException: Exception, @unchecked Sendable {
  override var reason: String { "The picture could not be read." }
}
