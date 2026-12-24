import UIKit

/// Owns the files behind an open image viewer, from the tap until it has closed.
@MainActor
final class T3NativeImagePresentation {
  nonisolated let identifier: String
  private let images: [T3ViewerImage]
  private let viewer: T3ImageViewerController
  private var completion: ((Error?) -> Void)?
  private var urls: [Int: URL] = [:]
  private var loading: [Int: Task<Void, Never>] = [:]
  private var files: [URL] = []
  private var dismissRequested = false
  private var finished = false

  init(identifier: String, images: [T3ViewerImage], selectedIndex: Int, backdrop: UIColor,
       completion: @escaping (Error?) -> Void) {
    self.identifier = identifier
    self.images = images
    self.completion = completion
    viewer = T3ImageViewerController(items: images, selectedIndex: selectedIndex, backdrop: backdrop)
  }

  func present(from presenter: UIViewController) {
    viewer.onAppear = { [weak self] in
      // UIKit clears the current transition only after the appearance callbacks.
      DispatchQueue.main.async { if self?.dismissRequested == true { self?.dismiss() } }
    }
    // The chat may open its next image while this one is still shrinking into place, so the
    // promise settles first. Holding self here keeps the files until the viewer is gone.
    viewer.onClosing = { [weak self] in self?.settle() }
    viewer.onClose = { self.finish() }
    viewer.onPageChange = { [weak self] in self?.loadNearby() }
    presenter.present(viewer, animated: true)
    // UIKit refuses silently when the presenter is mid-transition.
    if viewer.presentingViewController == nil { finish(error: URLError(.cancelled)) }
  }

  /// A nil URL means the image could not be found.
  func setImage(at index: Int, url: URL?) {
    guard !finished, images.indices.contains(index) else { return }
    guard let url else { images[index].original = .failed; return }
    urls[index] = url
    loadNearby()
  }

  func dismiss() {
    dismissRequested = true
    guard !finished, !viewer.isBeingPresented, !viewer.isBeingDismissed else { return }
    guard let presenter = viewer.presentingViewController else { finish(); return }
    // Through the presenter, so an open share sheet closes with the viewer.
    presenter.dismiss(animated: true) { [weak self] in self?.finish() }
  }

  /// The image on screen loads first; its neighbours never compete with it for a slow link.
  private func loadNearby() {
    let current = viewer.currentIndex
    load(current)
    guard loading.isEmpty else { return }
    for index in [current + 1, current - 1] where load(index) { return }
  }

  @discardableResult
  private func load(_ index: Int) -> Bool {
    guard loading[index] == nil, let url = urls.removeValue(forKey: index) else { return false }
    loading[index] = Task { [weak self, title = images[index].title] in
      let file = try? await T3NativeFilePresentation.prepareFile(url: url, title: title)
      guard let self, !finished else {
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        return
      }
      loading[index] = nil
      if let file { files.append(file) }
      images[index].original = file.map { .file($0) } ?? .failed
      loadNearby()
    }
    return true
  }

  private func finish(error: Error? = nil) {
    guard !finished else { return }
    finished = true
    for task in loading.values { task.cancel() }
    for file in files { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
    viewer.onClose = nil
    settle(error: error)
  }

  private func settle(error: Error? = nil) {
    completion?(error)
    completion = nil
  }
}
