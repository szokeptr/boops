import SwiftUI

struct BotListView: View {
  @EnvironmentObject private var store: WatchStore
  @EnvironmentObject private var call: CallSession

  var body: some View {
    Group {
      if store.targets.isEmpty {
        VStack(spacing: 8) {
          Image(systemName: "iphone")
            .font(.title2)
          Text("Open Boops on your iPhone to bring your bots here.")
            .font(.footnote)
            .multilineTextAlignment(.center)
            .foregroundStyle(.secondary)
        }
        .padding()
      } else {
        List(store.targets) { target in
          Button {
            call.start(target)
          } label: {
            HStack(spacing: 10) {
              BotAvatar(bot: target.bot, size: 32)
              Text(target.bot.name)
                .lineLimit(1)
            }
          }
        }
      }
    }
    .navigationTitle("Boops")
    .fullScreenCover(isPresented: callShown) {
      CallView()
    }
  }

  private var callShown: Binding<Bool> {
    Binding(
      get: { call.target != nil },
      set: { shown in
        if !shown {
          call.hangUp()
          call.dismiss()
        }
      }
    )
  }
}

struct CallView: View {
  @EnvironmentObject private var call: CallSession

  var body: some View {
    VStack(spacing: 10) {
      if let bot = call.target?.bot {
        BotAvatar(bot: bot, size: 56)
          .scaleEffect(call.phase == .speaking ? 1.08 : 1)
          .animation(.easeOut(duration: 0.2), value: call.phase)
        Text(bot.name)
          .font(.headline)
          .lineLimit(1)
      }
      Text(status)
        .font(.footnote)
        .foregroundStyle(statusIsError ? .red : .secondary)
        .multilineTextAlignment(.center)
        .lineLimit(3)
      Spacer(minLength: 0)
      if call.isActive {
        HStack(spacing: 16) {
          Button {
            call.toggleMute()
          } label: {
            Image(systemName: call.muted ? "mic.slash.fill" : "mic.fill")
          }
          .tint(call.muted ? .orange : .gray)
          .accessibilityLabel(call.muted ? "Unmute" : "Mute")
          Button(role: .destructive) {
            call.hangUp()
          } label: {
            Image(systemName: "phone.down.fill")
          }
          .tint(.red)
          .accessibilityLabel("End call")
        }
        .buttonStyle(.borderedProminent)
      } else {
        HStack(spacing: 16) {
          if let target = call.target {
            Button("Again") { call.start(target) }
          }
          Button("Done") { call.dismiss() }
        }
      }
    }
    .padding(.top, 4)
  }

  private var statusIsError: Bool {
    if case .failed = call.phase { return true }
    return false
  }

  private var status: String {
    switch call.phase {
    case .idle, .connecting: "Calling…"
    case .listening: call.muted ? "Muted" : "Listening"
    case .speaking: "Talking"
    case .ended: "Call ended"
    case .failed(let message): message
    }
  }
}

struct BotAvatar: View {
  let bot: WatchPayload.Bot
  let size: CGFloat

  var body: some View {
    ZStack {
      Circle().fill(.quaternary)
      if let avatar = bot.avatar, !avatar.isEmpty {
        Text(avatar).font(.system(size: size * 0.55))
      } else {
        Text(String(bot.name.prefix(1)).uppercased())
          .font(.system(size: size * 0.45, weight: .semibold))
      }
    }
    .frame(width: size, height: size)
  }
}
