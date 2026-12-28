import UIKit

/// Drawn over the chat while a drag hovers: an outline in the bot's colour and a label saying
/// where a drop goes, or why it can't.
final class T3DropHighlightView: UIView {
  struct Style {
    var tint: UIColor = .tintColor
    var ink: UIColor = .white
  }

  private static let inset: CGFloat = 8
  private static let cornerRadius: CGFloat = 30
  /// How far a header reaches below the safe area.
  var topInset: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }
  private let outline = UIView()
  private let label = UILabel()
  private let icon = UIImageView()
  private let bubble = UIView()

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    accessibilityElementsHidden = true
    alpha = 0

    if #available(iOS 26, *) {
      // Follows the screen's own corners where it meets them.
      outline.cornerConfiguration = .uniformCorners(
        radius: .containerConcentric(minimum: Self.cornerRadius))
    } else {
      outline.layer.cornerRadius = Self.cornerRadius
      outline.layer.cornerCurve = .continuous
    }
    outline.layer.borderWidth = 3
    addSubview(outline)

    label.font = UIFontMetrics(forTextStyle: .headline)
      .scaledFont(for: .systemFont(ofSize: 17, weight: .semibold), maximumPointSize: 28)
    label.numberOfLines = 2
    label.textAlignment = .center
    icon.contentMode = .scaleAspectFit
    icon.preferredSymbolConfiguration = .init(font: label.font, scale: .medium)
    icon.setContentHuggingPriority(.required, for: .horizontal)

    let row = UIStackView(arrangedSubviews: [icon, label])
    row.spacing = 8
    row.alignment = .center
    row.translatesAutoresizingMaskIntoConstraints = false
    bubble.layer.cornerCurve = .continuous
    bubble.layer.cornerRadius = 22
    bubble.layer.shadowOpacity = 0.18
    bubble.layer.shadowRadius = 12
    bubble.layer.shadowOffset = CGSize(width: 0, height: 4)
    bubble.translatesAutoresizingMaskIntoConstraints = false
    bubble.addSubview(row)
    addSubview(bubble)
    NSLayoutConstraint.activate([
      row.topAnchor.constraint(equalTo: bubble.topAnchor, constant: 12),
      row.bottomAnchor.constraint(equalTo: bubble.bottomAnchor, constant: -12),
      row.leadingAnchor.constraint(equalTo: bubble.leadingAnchor, constant: 18),
      row.trailingAnchor.constraint(equalTo: bubble.trailingAnchor, constant: -20),
      bubble.centerXAnchor.constraint(equalTo: centerXAnchor),
      bubble.centerYAnchor.constraint(equalTo: safeAreaLayoutGuide.centerYAnchor),
      bubble.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, constant: -64),
    ])
  }

  required init?(coder: NSCoder) {
    nil
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // The composer sits in the bottom safe area, so the outline reaches around it.
    let area = bounds.inset(
      by: UIEdgeInsets(
        top: safeAreaInsets.top + topInset + Self.inset, left: safeAreaInsets.left + Self.inset,
        bottom: Self.inset, right: safeAreaInsets.right + Self.inset))
    outline.bounds.size = area.size
    outline.center = CGPoint(x: area.midX, y: area.midY)
  }

  func show(title: String, accepts: Bool, style: Style) {
    let tint = accepts ? style.tint : .systemGray
    outline.layer.borderColor = tint.resolvedColor(with: traitCollection).cgColor
    outline.backgroundColor = tint.withAlphaComponent(0.16)
    bubble.backgroundColor = accepts ? style.tint : .systemGray
    label.textColor = accepts ? style.ink : .white
    icon.tintColor = label.textColor
    label.text = title
    icon.image = UIImage(systemName: accepts ? "arrow.down.circle.fill" : "nosign")
    if alpha == 0, !UIAccessibility.isReduceMotionEnabled {
      outline.transform = CGAffineTransform(scaleX: 1.03, y: 1.03)
      bubble.transform = CGAffineTransform(scaleX: 0.9, y: 0.9)
    }
    UIView.animate(springDuration: 0.3, bounce: 0.15, options: .beginFromCurrentState) {
      self.alpha = 1
      self.outline.transform = .identity
      self.bubble.transform = .identity
    }
  }

  func hide() {
    UIView.animate(
      withDuration: 0.18, delay: 0, options: [.beginFromCurrentState, .curveEaseOut],
      animations: { self.alpha = 0 },
      completion: { finished in
        if finished, self.alpha == 0 { self.removeFromSuperview() }
      }
    )
  }
}
