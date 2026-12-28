import SwiftUI

@MainActor @Observable
final class ShareMessage {
  let bot: ShareBot
  /// Nil while the shared items are still being read.
  var items: [SharedItem]?
  var note = ""
  var isSending = false

  init(bot: ShareBot) {
    self.bot = bot
  }

  var isUnreadable: Bool { items?.isEmpty == true }

  func setThumbnail(_ thumbnail: UIImage?, for id: SharedItem.ID) {
    guard let index = items?.firstIndex(where: { $0.id == id }) else { return }
    items?[index].thumbnail = thumbnail
  }
}

@MainActor @Observable
final class ShareHandOffProgress {
  var isUnreadable = false
}

/// Shown while the items of a share without a picked bot are read; Boops opens right after.
struct ShareHandOffView: View {
  let progress: ShareHandOffProgress
  let onCancel: () -> Void

  var body: some View {
    NavigationStack {
      Group {
        if progress.isUnreadable { UnreadableItemText() } else { ProgressView() }
      }
      .toolbar { CancelButton(action: onCancel) }
    }
  }
}

private struct CancelButton: ToolbarContent {
  let action: () -> Void

  var body: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button("Cancel", systemImage: "xmark", action: action)
    }
  }
}

private struct UnreadableItemText: View {
  var body: some View {
    Text("Boops couldn’t read this item.").foregroundStyle(.secondary)
  }
}

/// The message to a bot picked in the share sheet: who it goes to, what is shared, a note, Send.
struct ShareMessageView: View {
  @Bindable var message: ShareMessage
  let onSend: () -> Void
  let onCancel: () -> Void
  @FocusState private var isNoteFocused: Bool

  private var color: Color { Color(hex: message.bot.color) ?? .accentColor }
  private var ink: Color { Color(hex: message.bot.ink) ?? .white }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(spacing: 24) {
          recipient
          SharedItemsPreview(items: message.items)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
      }
      .scrollBounceBehavior(.basedOnSize)
      .safeAreaInset(edge: .bottom) { composer }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { CancelButton(action: onCancel) }
    }
    .onAppear { isNoteFocused = true }
  }

  private var recipient: some View {
    VStack(spacing: 10) {
      Group {
        if let avatar = message.bot.avatar {
          Image(uiImage: avatar).resizable().scaledToFill()
        } else {
          color.overlay(Text(message.bot.name.prefix(1)).font(.largeTitle.bold()))
        }
      }
      .frame(width: 84, height: 84)
      .clipShape(.circle)
      Text(message.bot.name).font(.title3.weight(.semibold))
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("To \(message.bot.name)")
  }

  private var composer: some View {
    HStack(alignment: .bottom, spacing: 8) {
      TextField("Message \(message.bot.name)", text: $message.note, axis: .vertical)
        .lineLimit(1...5)
        .focused($isNoteFocused)
        .padding(.vertical, 9)
      Button(action: onSend) {
        ZStack {
          Circle().fill(color)
          if message.isSending {
            ProgressView().tint(ink)
          } else {
            Image(systemName: "arrow.up").font(.system(size: 17, weight: .bold))
              .foregroundStyle(ink)
          }
        }
        .frame(width: 34, height: 34)
      }
      .buttonStyle(.plain)
      .opacity(message.isUnreadable ? 0.4 : 1)
      .disabled(message.isUnreadable)
      .accessibilityLabel("Send")
      .padding(.bottom, 3)
    }
    .disabled(message.isSending)
    .padding(.leading, 16)
    .padding(.trailing, 5)
    .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 21))
    .padding(.horizontal, 12)
    .padding(.bottom, 8)
  }
}

private struct SharedItemsPreview: View {
  let items: [SharedItem]?

  var body: some View {
    if let items {
      let media = items.filter(\.isMedia)
      VStack(spacing: 10) {
        if items.isEmpty {
          UnreadableItemText()
        }
        if media.count == 1 {
          SharedMediaView(item: media[0])
            .aspectRatio(aspectRatio(of: media[0]), contentMode: .fit)
            .frame(maxHeight: 260)
        } else if !media.isEmpty {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 6)], spacing: 6) {
            ForEach(media) { SharedMediaView(item: $0).aspectRatio(1, contentMode: .fit) }
          }
        }
        ForEach(items.filter { !$0.isMedia }) { SharedRow(item: $0) }
      }
    } else {
      ProgressView().frame(height: 120)
    }
  }

  private func aspectRatio(of item: SharedItem) -> CGFloat {
    guard let size = item.thumbnail?.size, size.height > 0 else { return 1 }
    return size.width / size.height
  }
}

private struct SharedMediaView: View {
  let item: SharedItem

  var body: some View {
    Color(.tertiarySystemFill)
      .overlay {
        if let thumbnail = item.thumbnail {
          Image(uiImage: thumbnail).resizable().scaledToFill()
        }
      }
      .overlay {
        if item.payload.type == .video {
          Image(systemName: "play.circle.fill").font(.largeTitle)
            .symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.45))
        }
      }
      .clipShape(.rect(cornerRadius: 16))
      .accessibilityElement()
      .accessibilityLabel(item.payload.type == .video ? "Video" : "Photo")
  }
}

/// A link, some text or a document.
private struct SharedRow: View {
  let item: SharedItem

  var body: some View {
    HStack(spacing: 12) {
      icon
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.subheadline.weight(.medium)).lineLimit(item.payload.type == .text ? 6 : 2)
        if let detail {
          Text(detail).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
        }
      }
      Spacer(minLength: 0)
    }
    .padding(12)
    .background(Color(.secondarySystemBackground), in: .rect(cornerRadius: 16))
    .accessibilityElement(children: .combine)
  }

  @ViewBuilder private var icon: some View {
    if let thumbnail = item.thumbnail {
      Image(uiImage: thumbnail).resizable().scaledToFit()
        .frame(width: 40, height: 40).clipShape(.rect(cornerRadius: 6))
    } else {
      Image(systemName: symbol).font(.title3).foregroundStyle(.secondary)
        .frame(width: 40, height: 40)
    }
  }

  private var symbol: String {
    switch item.payload.type {
    case .url: "link"
    case .text: "text.quote"
    case .audio: "waveform"
    case .file, .image, .video: "doc"
    }
  }

  private var title: String {
    switch item.payload.type {
    case .url: item.url?.host() ?? item.payload.value
    case .text: item.payload.value
    default: item.payload.metadata?.originalName ?? "File"
    }
  }

  private var detail: String? {
    switch item.payload.type {
    case .url: item.payload.value
    case .text: nil
    default:
      item.payload.metadata?.size.map {
        ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file)
      }
    }
  }
}

extension Color {
  /// `#rrggbb`, as the app writes bot colours.
  fileprivate init?(hex: String) {
    guard hex.count == 7, let value = UInt32(hex.dropFirst(), radix: 16) else { return nil }
    self.init(
      red: Double(value >> 16 & 0xFF) / 255,
      green: Double(value >> 8 & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255
    )
  }
}
