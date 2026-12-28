import ExpoModulesCore
import UIKit

/// Wraps a chat so anything dragged onto it lands in its composer.
final class T3ComposerDropTargetView: ExpoView {
  let onComposerDropStart = EventDispatcher()
  let onComposerDrop = EventDispatcher()
  private(set) lazy var receiver = T3DropReceiver(view: self)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    receiver.onDropStart = { [weak self] in self?.onComposerDropStart() }
    receiver.onDrop = { [weak self] content in
      self?.onComposerDrop([
        "files": content.files.map {
          [
            "uri": $0.url.absoluteString, "name": $0.url.lastPathComponent,
            "mimeType": $0.mimeType, "sizeBytes": $0.sizeBytes,
          ]
        },
        "text": content.text.joined(separator: "\n"),
        "folders": content.folders,
        "unreadable": content.unreadable,
      ])
    }
  }

  override func didAddSubview(_ subview: UIView) {
    super.didAddSubview(subview)
    receiver.keepHighlightOnTop()
  }

  static func enclosing(_ view: UIView) -> T3ComposerDropTargetView? {
    var ancestor = view.superview
    while let current = ancestor {
      if let target = current as? T3ComposerDropTargetView { return target }
      ancestor = current.superview
    }
    return nil
  }
}
