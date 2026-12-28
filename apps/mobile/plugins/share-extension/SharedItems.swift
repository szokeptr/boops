import QuickLookThumbnailing
import UIKit
import UniformTypeIdentifiers

/// One shared item, copied to where the app can read it. `payload` is what expo-sharing's JS side
/// expects; its types live in the generated `shared` folder.
struct SharedItem: Identifiable {
  let id = UUID()
  let payload: SharePayload
  var thumbnail: UIImage?

  var url: URL? { URL(string: payload.value) }
  var isMedia: Bool { payload.type == .image || payload.type == .video }
}

struct SharedItems {
  var items: [SharedItem] = []
  var unreadableCount = 0
}

struct SharedItemLoader {
  let appGroup: String
  private static let folderName = "shared-items"
  private static let staleAge: TimeInterval = 24 * 60 * 60

  func load(_ items: [NSExtensionItem]) async -> SharedItems {
    removeStaleCopies()
    var loaded = SharedItems()
    for provider in items.flatMap({ $0.attachments ?? [] }) {
      if let payload = await payload(from: provider) {
        loaded.items.append(SharedItem(payload: payload))
      } else {
        loaded.unreadableCount += 1
      }
    }
    return loaded
  }

  static func thumbnail(for item: SharedItem, scale: CGFloat) async -> UIImage? {
    guard let url = item.url, url.isFileURL else { return nil }
    let request = QLThumbnailGenerator.Request(
      fileAt: url, size: CGSize(width: 320, height: 320), scale: scale,
      representationTypes: .thumbnail)
    return try? await QLThumbnailGenerator.shared.generateBestRepresentation(for: request).uiImage
  }

  // MARK: Reading

  private func payload(from provider: NSItemProvider) async -> SharePayload? {
    func has(_ type: UTType) -> Bool {
      provider.hasItemConformingToTypeIdentifier(type.identifier)
    }
    if has(.url), !has(.fileURL) { return await link(provider) }
    if has(.audio) { return await file(provider, type: .audio, conformingTo: .audio) }
    if has(.movie) { return await file(provider, type: .video, conformingTo: .movie) }
    if has(.image) { return await file(provider, type: .image, conformingTo: .image) }
    if has(.fileURL) || has(.pdf) {
      return await file(provider, type: .file, conformingTo: .data)
    }
    if has(.text) { return await text(provider) }
    return nil
  }

  private func link(_ provider: NSItemProvider) async -> SharePayload? {
    guard let url = await loadItem(provider, UTType.url.identifier) as? URL else { return nil }
    return SharePayload(
      type: .url, value: url.absoluteString, mimeType: "text/html", metadata: nil)
  }

  private func text(_ provider: NSItemProvider) async -> SharePayload? {
    guard let text = await loadItem(provider, UTType.text.identifier) as? String else {
      return nil
    }
    return SharePayload(type: .text, value: text, mimeType: "text/plain", metadata: nil)
  }

  private func file(
    _ provider: NSItemProvider, type: ShareType, conformingTo wanted: UTType
  ) async -> SharePayload? {
    let identifier =
      provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: wanted) == true }
      ?? wanted.identifier
    let item = await loadItem(provider, identifier)
    let fallbackType = UTType(identifier)
    if let source = item as? URL {
      return store(named: source.lastPathComponent, type: type, fallbackType: fallbackType) {
        try FileManager.default.copyItem(at: source, to: $0)
      }
    }
    // A screenshot shared from its editor arrives as an image or bytes, never a file.
    let data = (item as? Data) ?? (item as? UIImage)?.pngData()
    guard let data else { return nil }
    let contentType = item is UIImage ? UTType.png : fallbackType
    let name = [type.rawValue, contentType?.preferredFilenameExtension]
      .compactMap { $0 }.joined(separator: ".")
    return store(named: name, type: type, fallbackType: contentType) { try data.write(to: $0) }
  }

  private func loadItem(_ provider: NSItemProvider, _ identifier: String) async -> Any? {
    await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: identifier) { item, _ in
        continuation.resume(returning: item)
      }
    }
  }

  // MARK: Copies

  private var folder: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
      .appendingPathComponent(Self.folderName, isDirectory: true)
  }

  /// A folder per item keeps two `IMG_0001.jpeg` apart under their own names.
  private func store(
    named name: String, type: ShareType, fallbackType: UTType?, write: (URL) throws -> Void
  ) -> SharePayload? {
    guard let parent = folder?.appendingPathComponent(UUID().uuidString, isDirectory: true) else {
      return nil
    }
    let destination = parent.appendingPathComponent(name.isEmpty ? type.rawValue : name)
    do {
      try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
      try write(destination)
    } catch {
      try? FileManager.default.removeItem(at: parent)
      return nil
    }
    let contentType = UTType(filenameExtension: destination.pathExtension) ?? fallbackType
    return SharePayload(
      type: type,
      value: destination.absoluteString,
      mimeType: contentType?.preferredMIMEType ?? "application/octet-stream",
      metadata: ShareMetadata(
        originalName: destination.lastPathComponent,
        size: try? destination.resourceValues(forKeys: [.fileSizeKey]).fileSize)
    )
  }

  /// The app deletes what it takes; this clears shares cancelled here.
  private func removeStaleCopies() {
    guard let folder else { return }
    let cutoff = Date().addingTimeInterval(-Self.staleAge)
    let copies = try? FileManager.default.contentsOfDirectory(
      at: folder, includingPropertiesForKeys: [.creationDateKey])
    for copy in copies ?? [] {
      let created = try? copy.resourceValues(forKeys: [.creationDateKey]).creationDate
      if let created, created < cutoff { try? FileManager.default.removeItem(at: copy) }
    }
  }
}
