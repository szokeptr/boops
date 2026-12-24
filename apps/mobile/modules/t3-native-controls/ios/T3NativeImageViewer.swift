import ImageIO
import UIKit
import UniformTypeIdentifiers
import VisionKit

/// One image of the group: opens on the pixels the chat already shows, then sharpens.
@MainActor
final class T3ViewerImage {
  enum Original {
    case loading
    case file(URL)
    case failed
  }

  let title: String
  let sourceView: () -> UIView?
  var original = Original.loading {
    didSet {
      page?.load()
      onChange?()
    }
  }
  var onChange: (() -> Void)?
  fileprivate weak var page: T3ImagePage?

  init(title: String, sourceView: @escaping () -> UIView?) {
    self.title = title
    self.sourceView = sourceView
  }

  /// The decoded image inside the source view. An image cropped in the chat is still whole here.
  var preview: UIImage? {
    guard let source = sourceView() else { return nil }
    var views = [source]
    while let view = views.popLast() {
      if let image = (view as? UIImageView)?.image, image.size.width > 1 { return image }
      views.append(contentsOf: view.subviews)
    }
    return nil
  }
}

/// Decodes at most 16 megapixels, so a page and its neighbours stay within memory.
private enum T3ImageDecoder {
  static let maxPixels = 16_000_000.0

  static func decode(_ url: URL) async -> UIImage? {
    await Task.detached(priority: .userInitiated) { bitmap(url) }.value
  }

  private nonisolated static func bitmap(_ url: URL) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Double,
      let height = properties[kCGImagePropertyPixelHeight] as? Double, width > 0, height > 0
    else { return nil }
    let shrink = min(1, (maxPixels / (width * height)).squareRoot())
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: max(width, height) * shrink,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map(UIImage.init(cgImage:))
  }

  nonisolated static func isAnimated(_ url: URL) -> Bool {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), CGImageSourceGetCount(source) > 1,
      let identifier = CGImageSourceGetType(source) as String?, let type = UTType(identifier)
    else { return false }
    return [.gif, .png, .webP].contains(type)
  }
}

fileprivate final class T3ImagePage: UIViewController, UIScrollViewDelegate {
  let index: Int
  private let item: T3ViewerImage
  private let scroll = UIScrollView()
  private let imageView = UIImageView()
  private let spinner = UIActivityIndicatorView(style: .medium)
  private let message = UILabel()
  private let status = UIStackView()
  private lazy var statusAtBottom = status.bottomAnchor.constraint(
    equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -48)
  private lazy var statusAtCenter = status.centerYAnchor.constraint(equalTo: view.centerYAnchor)
  private let textSelection = ImageAnalysisInteraction()
  private var loading: Task<Void, Never>?
  private var sharp: (image: UIImage, url: URL)?
  private var onScreen = false
  private var animating = false
  private let backdrop: UIColor

  init(index: Int, item: T3ViewerImage, backdrop: UIColor) {
    self.index = index
    self.backdrop = backdrop
    self.item = item
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  var isZoomed: Bool { scroll.zoomScale > scroll.minimumZoomScale + 0.01 }

  /// Where the image sits on screen, for the zoom back into its place in the chat.
  func imageRect(in view: UIView) -> CGRect? {
    imageView.image == nil ? nil : imageView.convert(imageView.bounds, to: view)
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    scroll.delegate = self
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false
    scroll.contentInsetAdjustmentBehavior = .never
    scroll.decelerationRate = .fast
    scroll.frame = view.bounds
    scroll.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(scroll)
    imageView.contentMode = .scaleAspectFit
    imageView.isUserInteractionEnabled = true
    imageView.isAccessibilityElement = true
    imageView.accessibilityTraits = .image
    imageView.accessibilityLabel = item.title
    scroll.addSubview(imageView)

    spinner.color = .white
    spinner.accessibilityLabel = "Loading image"
    message.textColor = .white
    message.font = .preferredFont(forTextStyle: .footnote)
    message.adjustsFontForContentSizeCategory = true
    message.textAlignment = .center
    message.numberOfLines = 0
    // Its own dark backing keeps it readable over a white screenshot.
    status.backgroundColor = UIColor.black.withAlphaComponent(0.5)
    status.layer.cornerRadius = 16
    status.isLayoutMarginsRelativeArrangement = true
    status.directionalLayoutMargins = .init(top: 6, leading: 6, bottom: 6, trailing: 6)
    status.isUserInteractionEnabled = false
    status.isHidden = true
    status.addArrangedSubview(spinner)
    status.addArrangedSubview(message)
    status.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(status)
    NSLayoutConstraint.activate([
      status.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      status.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -64),
      statusAtBottom,
    ])

    let doubleTap = UITapGestureRecognizer(target: self, action: #selector(toggleZoom))
    doubleTap.numberOfTapsRequired = 2
    scroll.addGestureRecognizer(doubleTap)
    let tap = UITapGestureRecognizer(target: self, action: #selector(toggleBars))
    tap.require(toFail: doubleTap)
    scroll.addGestureRecognizer(tap)

    show(item.preview)
    item.page = self
    load()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    if scroll.bounds.size != fittedIn { fit() }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    onScreen = true
    sharpen()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    onScreen = false
    scroll.setZoomScale(scroll.minimumZoomScale, animated: false)
  }

  fileprivate func load() {
    loading?.cancel()
    switch item.original {
    case .failed:
      finish(imageView.image == nil ? "Image unavailable" : "Couldn't load the full image")
    case .loading:
      loading = Task { [weak self] in await self?.waitQuietly() }
    case let .file(url):
      loading = Task { [weak self] in
        let waiting = Task { [weak self] in await self?.waitQuietly() }
        defer { waiting.cancel() }
        let image = await T3ImageDecoder.decode(url)
        guard let self, !Task.isCancelled else { return }
        waiting.cancel()
        guard let image else {
          finish(imageView.image == nil ? "This image can't be shown" : nil)
          return
        }
        finish(nil)
        sharp = (image, url)
        sharpen()
      }
    }
  }

  /// Swapping a full-size bitmap in mid-zoom drops frames, so a preview holds until the page settles.
  private func sharpen() {
    guard let sharp, !animating, onScreen || imageView.image == nil else { return }
    if imageView.image !== sharp.image { show(sharp.image) }
    guard onScreen else { return }
    if T3ImageDecoder.isAnimated(sharp.url) {
      animate(sharp.url)
    } else {
      offerTextSelection(sharp.image)
    }
  }

  /// Fast loads never flash a spinner.
  private func waitQuietly() async {
    try? await Task.sleep(for: .milliseconds(400))
    guard !Task.isCancelled else { return }
    message.isHidden = true
    spinner.startAnimating()
    showStatus()
  }

  private func finish(_ text: String?) {
    spinner.stopAnimating()
    message.text = text
    message.isHidden = text == nil
    if text == nil { status.isHidden = true } else { showStatus() }
  }

  private func showStatus() {
    statusAtBottom.isActive = imageView.image != nil
    statusAtCenter.isActive = imageView.image == nil
    status.isHidden = false
  }

  private func show(_ image: UIImage?) {
    guard let image else { return }
    // Dark lines on a transparent image would vanish against the black.
    let transparent: [CGImageAlphaInfo] = [.first, .last, .premultipliedFirst, .premultipliedLast]
    imageView.backgroundColor = image.cgImage.map { transparent.contains($0.alphaInfo) } == true
      ? backdrop : .clear
    let previous = imageView.image?.size
    imageView.image = image
    let sameShape = previous.map {
      abs(($0.width * image.size.height) / max($0.height * image.size.width, 1) - 1) < 0.05
    } ?? false
    // The sharp copy replaces the preview in place, wherever the reader has zoomed to.
    if !sameShape { fit() }
  }

  private func animate(_ url: URL) {
    animating = true
    CGAnimateImageAtURLWithBlock(url as CFURL, nil) { [weak self] _, frame, stop in
      guard let self, onScreen else {
        self?.animating = false
        stop.pointee = true
        return
      }
      imageView.image = UIImage(cgImage: frame)
    }
  }

  private func offerTextSelection(_ image: UIImage) {
    guard ImageAnalyzer.isSupported, textSelection.view == nil else { return }
    loading = Task { [weak self] in
      guard let analysis = try? await ImageAnalyzer().analyze(image, configuration: .init([.text])),
        let self, onScreen, analysis.hasResults(for: .text)
      else { return }
      imageView.addInteraction(textSelection)
      textSelection.preferredInteractionTypes = .textSelection
      textSelection.analysis = analysis
    }
  }

  func hideMessage() {
    if !message.isHidden { status.isHidden = true }
  }

  private var fittedIn = CGSize.zero

  private func fit() {
    fittedIn = scroll.bounds.size
    guard let size = imageView.image?.size, size.width > 0, size.height > 0,
      fittedIn.width > 0, fittedIn.height > 0
    else { return }
    scroll.minimumZoomScale = 1
    scroll.zoomScale = 1
    let fit = min(fittedIn.width / size.width, fittedIn.height / size.height)
    let fitted = CGSize(width: size.width * fit, height: size.height * fit)
    imageView.frame = CGRect(origin: .zero, size: fitted)
    scroll.contentSize = fitted
    // A tall screenshot must at least reach the width of the screen.
    scroll.maximumZoomScale = max(4, fittedIn.width / fitted.width * 2)
    center()
  }

  private func center() {
    let x = max(0, (scroll.bounds.width - scroll.contentSize.width) / 2)
    let y = max(0, (scroll.bounds.height - scroll.contentSize.height) / 2)
    scroll.contentInset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { imageView.image == nil ? nil : imageView }

  func scrollViewDidZoom(_ scrollView: UIScrollView) { center() }

  func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) {
    (parent?.parent as? T3ImageViewerController)?.setBars(hidden: true)
  }

  func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
    if !isZoomed { (parent?.parent as? T3ImageViewerController)?.setBars(hidden: false) }
  }

  @objc private func toggleBars() { (parent?.parent as? T3ImageViewerController)?.toggleBars() }

  @objc private func toggleZoom(_ gesture: UITapGestureRecognizer) {
    guard imageView.image != nil else { return }
    if isZoomed {
      scroll.setZoomScale(scroll.minimumZoomScale, animated: true)
      return
    }
    let scale = max(2.5, scroll.bounds.width / max(imageView.frame.width, 1))
    let point = gesture.location(in: imageView)
    let size = CGSize(width: scroll.bounds.width / scale, height: scroll.bounds.height / scale)
    scroll.zoom(to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2,
                           width: size.width, height: size.height), animated: true)
  }
}

/// Full-screen images from a message. It opens at once and never waits for a download.
final class T3ImageViewerController: UIViewController, UIPageViewControllerDataSource,
  UIPageViewControllerDelegate {
  var onAppear: (() -> Void)?
  /// The close can no longer be called off, though its animation still runs.
  var onClosing: (() -> Void)?
  var onClose: (() -> Void)?
  var onPageChange: (() -> Void)?
  private let items: [T3ViewerImage]
  private let selectedIndex: Int
  private let pages = UIPageViewController(
    transitionStyle: .scroll, navigationOrientation: .horizontal, options: [.interPageSpacing: 20])
  private let bar = UINavigationBar()
  private var barsHidden = false
  private let backdrop: UIColor
  private let barItem = UINavigationItem()
  private lazy var shareItem = UIBarButtonItem(systemItem: .action, primaryAction: UIAction { [weak self] _ in
    self?.share()
  })

  init(items: [T3ViewerImage], selectedIndex: Int, backdrop: UIColor) {
    self.backdrop = backdrop
    self.items = items
    self.selectedIndex = selectedIndex
    super.init(nibName: nil, bundle: nil)
    modalPresentationStyle = .fullScreen
    overrideUserInterfaceStyle = .dark
    if UIAccessibility.isReduceMotionEnabled {
      modalTransitionStyle = .crossDissolve
      return
    }
    let options = UIViewController.Transition.ZoomOptions()
    options.dimmingColor = .black
    options.alignmentRectProvider = { context in
      guard let viewer = context.zoomedViewController as? T3ImageViewerController,
        let page = viewer.page
      else { return .null }
      viewer.view.layoutIfNeeded()
      guard let rect = page.imageRect(in: viewer.view) else { return .null }
      return rect
    }
    options.interactiveDismissShouldBegin = { [weak self] context in
      guard let page = self?.page, !page.isZoomed else { return false }
      return context.velocity.dy > abs(context.velocity.dx)
    }
    preferredTransition = .zoom(options: options) { context in
      guard let viewer = context.zoomedViewController as? T3ImageViewerController else { return nil }
      return viewer.current.sourceView()
    }
  }

  required init?(coder: NSCoder) { nil }

  private var page: T3ImagePage? { pages.viewControllers?.first as? T3ImagePage }
  var currentIndex: Int { page?.index ?? selectedIndex }
  private var current: T3ViewerImage { items[currentIndex] }

  override func viewDidLoad() {
    super.viewDidLoad()
    // Clear while it zooms, so only the picture moves; the transition's own dimming is the black.
    view.backgroundColor = UIAccessibility.isReduceMotionEnabled ? .black : .clear
    pages.dataSource = items.count > 1 ? self : nil
    pages.delegate = self
    addChild(pages)
    pages.view.frame = view.bounds
    pages.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(pages.view)
    pages.didMove(toParent: self)
    pages.setViewControllers([page(at: selectedIndex)].compactMap { $0 }, direction: .forward, animated: false)

    let appearance = UINavigationBarAppearance()
    appearance.configureWithTransparentBackground()
    bar.standardAppearance = appearance
    bar.tintColor = .white
    bar.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(bar)
    NSLayoutConstraint.activate([
      bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
    ])
    let close = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { [weak self] _ in
      self?.dismiss(animated: true)
    })
    close.accessibilityLabel = "Close image"
    barItem.leftBarButtonItem = close
    barItem.rightBarButtonItem = shareItem
    bar.items = [barItem]
    for item in items { item.onChange = { [weak self] in self?.updateBar() } }
    updateBar()
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    guard isBeingDismissed else { return }
    if !UIAccessibility.isReduceMotionEnabled { view.backgroundColor = .clear }
    guard let transitionCoordinator, transitionCoordinator.isInteractive else {
      onClosing?()
      return
    }
    transitionCoordinator.notifyWhenInteractionChanges { [weak self] context in
      if !context.isCancelled { self?.onClosing?() }
    }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    view.backgroundColor = .black
    onAppear?()
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed { onClose?() }
  }

  override func accessibilityPerformEscape() -> Bool {
    dismiss(animated: true)
    return true
  }

  override var prefersStatusBarHidden: Bool { barsHidden }

  private func updateBar() {
    if items.count > 1 { barItem.title = "\(currentIndex + 1) of \(items.count)" }
    if case .file = current.original { shareItem.isEnabled = true } else { shareItem.isEnabled = false }
  }

  private func share() {
    guard case let .file(url) = current.original else { return }
    let activity = UIActivityViewController(activityItems: [url], applicationActivities: nil)
    activity.popoverPresentationController?.barButtonItem = shareItem
    present(activity, animated: true)
  }

  func toggleBars() { setBars(hidden: !barsHidden) }

  func setBars(hidden: Bool) {
    // Hidden bars would take Close and Share away from VoiceOver.
    guard hidden != barsHidden, !UIAccessibility.isVoiceOverRunning else { return }
    barsHidden = hidden
    if hidden { page?.hideMessage() }
    UIView.animate(withDuration: 0.2) {
      self.bar.alpha = hidden ? 0 : 1
      self.setNeedsStatusBarAppearanceUpdate()
    }
  }

  private func page(at index: Int) -> UIViewController? {
    items.indices.contains(index) ? T3ImagePage(index: index, item: items[index], backdrop: backdrop) : nil
  }

  func pageViewController(_ controller: UIPageViewController, viewControllerBefore page: UIViewController)
    -> UIViewController? { (page as? T3ImagePage).flatMap { self.page(at: $0.index - 1) } }

  func pageViewController(_ controller: UIPageViewController, viewControllerAfter page: UIViewController)
    -> UIViewController? { (page as? T3ImagePage).flatMap { self.page(at: $0.index + 1) } }

  func pageViewController(_ controller: UIPageViewController, didFinishAnimating finished: Bool,
                          previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
    guard completed else { return }
    updateBar()
    onPageChange?()
  }
}
