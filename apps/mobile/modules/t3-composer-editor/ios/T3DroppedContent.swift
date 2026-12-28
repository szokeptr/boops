import UIKit
import UniformTypeIdentifiers

/// What the composer makes of one dragged item.
enum T3DroppedItem {
  case file(typeIdentifier: String)
  case link
  case text
  case folder
  case unsupported

  init(_ provider: NSItemProvider) {
    let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
    // Types come most faithful first, so the first match is the sender's best copy.
    let contents = types.filter { $0.conforms(to: .data) && !$0.conforms(to: .url) }
    let media = contents.first { type in Self.fileTypes.contains { type.conforms(to: $0) } }
    // Something with a place on disk. A text file is one of those, not text to insert.
    let isDocument =
      types.contains { $0.conforms(to: .fileURL) }
      || !provider.registeredTypeIdentifiers(fileOptions: .openInPlace).isEmpty

    // Styled text and Live Photos bring a bundle, which is a directory too, beside usable data.
    if contents.isEmpty, types.contains(where: { $0.conforms(to: .directory) }) {
      self = .folder
    } else if let media {
      self = .file(typeIdentifier: media.identifier)
    } else if isDocument {
      self = contents.first.map { .file(typeIdentifier: $0.identifier) } ?? .folder
    } else if provider.canLoadObject(ofClass: URL.self) {
      self = .link
    } else if provider.canLoadObject(ofClass: String.self) {
      self = .text
    } else if let content = contents.first {
      self = .file(typeIdentifier: content.identifier)
    } else {
      self = .unsupported
    }
  }

  var isAccepted: Bool {
    switch self {
    case .file, .link, .text: true
    case .folder, .unsupported: false
    }
  }

  var isFile: Bool {
    if case .file = self { true } else { false }
  }

  /// Sent as files even when the sender also offers a link or text for them.
  private static let fileTypes: [UTType] = [
    .image, .audiovisualContent, .pdf, .archive, .vCard, .calendarEvent,
  ]
}

/// Everything one drop brought, read and ready for JS.
struct T3DroppedContent {
  struct File {
    let url: URL
    let mimeType: String
    let sizeBytes: Int
  }

  var files: [File] = []
  /// Links and text, in the order they were dragged.
  var text: [String] = []
  var folders = 0
  var unreadable = 0

  private enum Loaded {
    case file(File)
    case text(String)
  }

  /// UIKit only hands out the data during the drop, so call this from `performDrop`.
  static func load(
    _ providers: [NSItemProvider],
    completion: @escaping (T3DroppedContent) -> Void
  ) {
    removeStaleCopies()
    let group = DispatchGroup()
    let lock = NSLock()
    var loaded = [Loaded?](repeating: nil, count: providers.count)
    var content = T3DroppedContent()

    for (index, provider) in providers.enumerated() {
      let store = { (item: Loaded?) in
        lock.withLock { loaded[index] = item }
        group.leave()
      }
      switch T3DroppedItem(provider) {
      case .file(let typeIdentifier):
        group.enter()
        provider.loadFileRepresentation(forTypeIdentifier: typeIdentifier) { url, _ in
          store(url.flatMap { copyFile($0, typeIdentifier: typeIdentifier) }.map(Loaded.file))
        }
      case .link:
        group.enter()
        _ = provider.loadObject(ofClass: URL.self) { url, _ in
          store((url?.absoluteString).map(Loaded.text))
        }
      case .text:
        group.enter()
        _ = provider.loadObject(ofClass: String.self) { text, _ in
          store(text.map(Loaded.text))
        }
      case .folder:
        content.folders += 1
      case .unsupported:
        content.unreadable += 1
      }
    }

    let skipped = content.folders + content.unreadable
    group.notify(queue: .main) {
      for case .some(let item) in loaded {
        switch item {
        case .file(let file): content.files.append(file)
        case .text(let text): content.text.append(text)
        }
      }
      content.unreadable +=
        providers.count - skipped - content.files.count - content.text.count
      completion(content)
    }
  }

  private static let directory = FileManager.default.temporaryDirectory
    .appendingPathComponent("t3-composer-drop", isDirectory: true)
  private static let staleAge: TimeInterval = 60 * 60

  /// The provider deletes its file when the callback returns, so it moves out. A folder per file
  /// keeps two `IMG_0001.jpeg` apart under their own names.
  private static func copyFile(_ source: URL, typeIdentifier: String) -> File? {
    let manager = FileManager.default
    let folder = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let destination = folder.appendingPathComponent(source.lastPathComponent)
    do {
      try manager.createDirectory(at: folder, withIntermediateDirectories: true)
      do {
        try manager.moveItem(at: source, to: destination)
      } catch {
        try manager.copyItem(at: source, to: destination)
      }
      let size = try destination.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
      let type = UTType(filenameExtension: destination.pathExtension) ?? UTType(typeIdentifier)
      return File(
        url: destination,
        mimeType: type?.preferredMIMEType ?? "application/octet-stream",
        sizeBytes: size
      )
    } catch {
      try? manager.removeItem(at: folder)
      return nil
    }
  }

  /// JS deletes each copy once it is attached; this catches the ones an app exit left behind.
  private static func removeStaleCopies() {
    let manager = FileManager.default
    let cutoff = Date().addingTimeInterval(-staleAge)
    let folders = try? manager.contentsOfDirectory(
      at: directory, includingPropertiesForKeys: [.creationDateKey])
    for folder in folders ?? [] {
      let created = try? folder.resourceValues(forKeys: [.creationDateKey]).creationDate
      if let created, created < cutoff { try? manager.removeItem(at: folder) }
    }
  }
}
