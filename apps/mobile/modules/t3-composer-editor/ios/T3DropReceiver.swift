import UIKit

/// Takes drops for a chat: watches the whole chat and, through the composer's text field, the
/// field too. The field keeps plain text, which UIKit drops at the caret under the finger.
final class T3DropReceiver: NSObject, UIDropInteractionDelegate {
  /// The composer: where dropped items fly to, and whether it takes any right now.
  protocol Composer: UIView {
    var isReadOnly: Bool { get }
  }

  var isEnabled = true
  var title = ""
  var style = T3DropHighlightView.Style()
  var topInset: CGFloat {
    get { highlight.topInset }
    set { highlight.topInset = newValue }
  }
  weak var composer: Composer?
  /// Called as a drop lands, before its items are read, so a send can wait for them.
  var onDropStart: (() -> Void)?
  var onDrop: ((T3DroppedContent) -> Void)?

  private unowned let view: UIView
  private let highlight = T3DropHighlightView()
  private var chatSession: UIDropSession?
  private var fieldSession: UIDropSession?

  init(view: UIView) {
    self.view = view
    super.init()
    view.addInteraction(UIDropInteraction(delegate: self))
  }

  private var isOpen: Bool { isEnabled && composer?.isReadOnly != true }

  // MARK: The chat

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    // The app’s own text drags, such as words moved inside the composer, stay in the field.
    isOpen && (session.localDragSession == nil || takesFromField(session))
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnter session: UIDropSession) {
    chatSession = session
    updateHighlight()
  }

  func dropInteraction(
    _ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession
  ) -> UIDropProposal {
    UIDropProposal(operation: isOpen && Self.accepts(session) ? .copy : .forbidden)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) {
    chatSession = nil
    updateHighlight()
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) {
    chatSession = nil
    updateHighlight()
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    receive(session.items.map(\.itemProvider))
  }

  func dropInteraction(
    _ interaction: UIDropInteraction, previewForDropping item: UIDragItem,
    withDefault defaultPreview: UITargetedDragPreview
  ) -> UITargetedDragPreview? {
    guard let composer, composer.window != nil else { return defaultPreview }
    let center = composer.convert(
      CGPoint(x: composer.bounds.midX, y: composer.bounds.midY), to: view)
    return defaultPreview.retargetedPreview(
      with: UIDragPreviewTarget(
        container: view, center: center, transform: CGAffineTransform(scaleX: 0.2, y: 0.2)))
  }

  // MARK: The text field

  /// Whether a drop on the text field is for the chat, not text for the field itself.
  func takesFromField(_ session: UIDropSession) -> Bool {
    isOpen && session.items.contains { T3DroppedItem($0.itemProvider).isFile }
  }

  func fieldHover(_ session: UIDropSession?) {
    fieldSession = session
    updateHighlight()
  }

  func receive(_ providers: [NSItemProvider]) {
    onDropStart?()
    T3DroppedContent.load(providers) { [weak self] content in
      self?.onDrop?(content)
    }
  }

  // MARK: Highlight

  private static func accepts(_ session: UIDropSession) -> Bool {
    session.items.contains { T3DroppedItem($0.itemProvider).isAccepted }
  }

  private var highlightedSession: UIDropSession? {
    if let fieldSession { return takesFromField(fieldSession) ? fieldSession : nil }
    return chatSession
  }

  /// Runs a turn later: crossing between chat and field leaves one before it enters the other.
  private func updateHighlight() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard isOpen, let session = highlightedSession else { return highlight.hide() }
      if highlight.superview !== view {
        highlight.frame = view.bounds
        highlight.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(highlight)
        highlight.layoutIfNeeded()
      }
      let accepts = Self.accepts(session)
      highlight.show(
        title: accepts ? title : Self.refusal(for: session), accepts: accepts, style: style)
    }
  }

  /// React adds and removes its views by position, so the highlight has to stay last.
  func keepHighlightOnTop() {
    guard highlight.superview === view, view.subviews.last !== highlight else { return }
    view.bringSubviewToFront(highlight)
  }

  private static func refusal(for session: UIDropSession) -> String {
    let isFolder = session.items.contains {
      if case .folder = T3DroppedItem($0.itemProvider) { true } else { false }
    }
    return isFolder ? "Folders can’t be attached" : "This can’t be attached"
  }
}
