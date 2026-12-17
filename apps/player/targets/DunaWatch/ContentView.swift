import SwiftUI
import WatchKit

/// Duna colours on the Watch. Swift has no token pipeline, so these mirror
/// `docs/design/tideline-4.1.1/tokens.json` by role; keep the names in step.
enum DunaWatchPalette {
  /// Team A identity (Dune).
  static let teamA = Color(red: 0.851, green: 0.765, blue: 0.627)
  /// Team B identity (Tide).
  static let teamB = Color(red: 0.561, green: 0.706, blue: 0.918)
  /// Night Court: ink on the light team discs.
  static let ink = Color(red: 0.055, green: 0.102, blue: 0.133)
  /// Solar: live states only (the recording dot).
  static let live = Color(red: 0.949, green: 0.329, blue: 0.176)
  /// Attention: side switch, camera needs a look.
  static let attention = Color(red: 0.949, green: 0.769, blue: 0.420)
  /// Urgent: the camera phone is about to die.
  static let urgent = Color(red: 0.722, green: 0.227, blue: 0.090)
  static let secondary = Color.white.opacity(0.62)
  static let quiet = Color.white.opacity(0.4)

  static func team(_ side: String) -> Color { side == "A" ? teamA : teamB }
}

enum DunaWatchType {
  /// Numbers are Geist 600 with tabular figures (falls back to SF Rounded
  /// if the bundled face is missing).
  static func number(_ size: CGFloat) -> Font {
    Font.custom("Geist-SemiBold", size: size, relativeTo: .title).monospacedDigit()
  }

  /// Small uppercase labels are Geist Mono.
  static func label(_ size: CGFloat = 10) -> Font {
    Font.custom("GeistMono-Medium", size: size, relativeTo: .caption2)
  }
}

struct ContentView: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  @State private var showingCamera = false
  @State private var showingMatch = false

  var body: some View {
    NavigationStack {
      ZStack {
        if scoring.matchComplete {
          MatchCompleteView()
        } else if scoring.betweenSets {
          ServerPickerView(mode: .nextSet)
        } else if scoring.awaitingServer && scoring.current.a + scoring.current.b == 0 {
          ServerPickerView(mode: scoring.currentSetIndex == 0 ? .matchStart : .nextSet)
        } else {
          ScoreFace()
        }
      }
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button {
            showingCamera = true
          } label: {
            Image(systemName: scoring.isFilming ? "video.fill" : "video")
              .font(.system(size: 14, weight: .semibold))
          }
          .accessibilityLabel("Camera")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button {
            showingMatch = true
          } label: {
            Image(systemName: "gearshape")
              .font(.system(size: 14, weight: .semibold))
          }
          .accessibilityLabel("Match")
        }
      }
      .sheet(isPresented: $showingCamera) {
        CameraView()
      }
      .sheet(isPresented: $showingMatch) {
        NavigationStack { MatchSheet() }
      }
    }
  }
}

// MARK: - The face

struct ScoreFace: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    GeometryReader { proxy in
      let height = proxy.size.height
      let points = min(40, height * 0.25)
      let setsSize = min(26, height * 0.16)
      ZStack {
        VStack(spacing: max(2, height * 0.02)) {
          if let alert = alertText {
            AlertBanner(text: alert.text, color: alert.color)
          }
          TeamRow(side: "A")
          ScoreRow(side: "A", points: points, setsSize: setsSize)
          ScoreRow(side: "B", points: points, setsSize: setsSize)
          TeamRow(side: "B")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        SideHints()
        if let toast = scoring.toast {
          ToastView(toast: toast)
            .frame(maxHeight: .infinity, alignment: toastAlignment(toast))
            .transition(toastTransition(toast))
            .id(toast.id)
        }
      }
      .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: scoring.toast)
      .contentShape(Rectangle())
      .gesture(swipe)
    }
    .toolbar {
      ToolbarItemGroup(placement: .bottomBar) {
        Button {
          scoring.markHighlight()
        } label: {
          Image(systemName: "star.fill")
        }
        .accessibilityLabel("Mark a highlight")
        BottomStatus()
        Button {
          scoring.undoLastPoint()
        } label: {
          Image(systemName: "arrow.uturn.backward")
        }
        .disabled(!scoring.canUndo)
        .accessibilityLabel("Undo last point")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityAction(named: "Point to \(scoring.teamA)") { scoring.addPoint(to: "A") }
    .accessibilityAction(named: "Point to \(scoring.teamB)") { scoring.addPoint(to: "B") }
    .accessibilityAction(named: "Undo last point") { scoring.undoLastPoint() }
    .accessibilityAction(named: "Mark a highlight") { scoring.markHighlight() }
  }

  /// The four swipes. They never change: up = A, down = B, left = undo,
  /// right = highlight.
  private var swipe: some Gesture {
    DragGesture(minimumDistance: 22)
      .onEnded { value in
        let x = value.translation.width
        let y = value.translation.height
        if abs(y) > abs(x) {
          scoring.addPoint(to: y < 0 ? "A" : "B")
        } else if x > 0 {
          scoring.markHighlight()
        } else {
          scoring.undoLastPoint()
        }
      }
  }

  private var alertText: (text: String, color: Color)? {
    if scoring.captureDeviceBatteryCritical {
      return ("iPhone at \(scoring.captureDeviceBatteryPercent)% · plug it in", DunaWatchPalette.urgent)
    }
    if scoring.captureInterrupted {
      return (scoring.captureAlertMessage ?? "Check iPhone camera", DunaWatchPalette.attention)
    }
    return nil
  }

  private func toastAlignment(_ toast: WatchToast) -> Alignment {
    if case .point(let side) = toast.kind { return side == "A" ? .top : .bottom }
    return .center
  }

  private func toastTransition(_ toast: WatchToast) -> AnyTransition {
    guard !reduceMotion else { return .opacity }
    if case .point(let side) = toast.kind {
      // The +1 slides the way the finger went.
      return .move(edge: side == "A" ? .bottom : .top).combined(with: .opacity)
    }
    return .opacity
  }
}

struct TeamRow: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  let side: String

  var body: some View {
    let serving = scoring.server?.side == side
    let players = scoring.players(of: side)
    let serverIndex = serving ? scoring.server?.player ?? 0 : nil
    HStack(spacing: 6) {
      if side == "A" { chevron(serving: serving) }
      HStack(spacing: -7) {
        ForEach(0..<2, id: \.self) { index in
          let isServer = serverIndex == index
          PlayerDisc(
            name: players[index],
            initials: scoring.initials(players[index]),
            color: DunaWatchPalette.team(side),
            size: isServer ? 32 : (serving ? 24 : 26),
            isServer: isServer,
            badgeOnLeading: index == 0
          )
          .opacity(serving && !isServer ? 0.7 : 1)
          .zIndex(isServer ? 1 : 0)
        }
      }
      if side == "B" { chevron(serving: serving) }
    }
    .frame(height: 34)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(accessibilityText(serving: serving, players: players, serverIndex: serverIndex))
  }

  private func chevron(serving: Bool) -> some View {
    Image(systemName: side == "A" ? "chevron.up" : "chevron.down")
      .font(.system(size: 13, weight: .heavy))
      .foregroundStyle(DunaWatchPalette.team(side))
      .opacity(serving ? 1 : 0.35)
  }

  private func accessibilityText(serving: Bool, players: [String], serverIndex: Int?) -> String {
    let team = side == "A" ? scoring.teamA : scoring.teamB
    guard serving, let serverIndex else { return team }
    return "\(team), \(players[serverIndex]) serving"
  }
}

/// A player: their initials on the team colour. The server is bigger, in
/// front, with a ring and a ball badge on the outside corner.
struct PlayerDisc: View {
  let name: String
  let initials: String
  let color: Color
  let size: CGFloat
  let isServer: Bool
  let badgeOnLeading: Bool

  var body: some View {
    ZStack(alignment: badgeOnLeading ? .topLeading : .topTrailing) {
      Circle()
        .fill(color)
        .overlay(
          Text(initials)
            .font(.system(size: size * 0.4, weight: .semibold))
            .foregroundStyle(DunaWatchPalette.ink)
        )
        .overlay(Circle().stroke(isServer ? Color.white : Color.black, lineWidth: isServer ? 2.5 : 1.5))
        .frame(width: size, height: size)
        .padding(isServer ? 5 : 0)
      if isServer {
        ServeBall()
          .frame(width: 16, height: 16)
      }
    }
  }
}

struct ServeBall: View {
  var body: some View {
    Circle()
      .fill(Color.white)
      .overlay(
        Image(systemName: "volleyball.fill")
          .font(.system(size: 10, weight: .bold))
          .foregroundStyle(DunaWatchPalette.ink)
      )
      .overlay(Circle().stroke(Color.black, lineWidth: 1.5))
      .accessibilityHidden(true)
  }
}

struct ScoreRow: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  let side: String
  let points: CGFloat
  let setsSize: CGFloat

  var body: some View {
    let sets = side == "A" ? scoring.setsWonA : scoring.setsWonB
    let current = side == "A" ? scoring.current.a : scoring.current.b
    HStack(alignment: .firstTextBaseline, spacing: 14) {
      Text("\(sets)")
        .font(DunaWatchType.number(setsSize))
        .foregroundStyle(DunaWatchPalette.team(side))
        .frame(minWidth: setsSize * 0.8, alignment: .trailing)
      Text("\(current)")
        .font(DunaWatchType.number(points))
        .foregroundStyle(.white)
        .frame(minWidth: points * 1.3, alignment: .leading)
        .contentTransition(.numericText())
    }
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(side == "A" ? scoring.teamA : scoring.teamB): \(current) points, \(sets) sets")
  }
}

struct SideHints: View {
  var body: some View {
    HStack {
      hint(symbol: "chevron.left", label: "UNDO")
      Spacer()
      hint(symbol: "chevron.right", label: "HIGHLIGHT")
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private func hint(symbol: String, label: String) -> some View {
    VStack(spacing: 3) {
      Image(systemName: symbol)
        .font(.system(size: 9, weight: .semibold))
      Text(label)
        .font(DunaWatchType.label(7))
        .fixedSize()
        .rotationEffect(.degrees(-90))
        .frame(width: 9, height: label.count > 4 ? 52 : 28)
    }
    .foregroundStyle(DunaWatchPalette.quiet)
  }
}

struct BottomStatus: View {
  @EnvironmentObject private var scoring: WatchScoringStore

  var body: some View {
    if scoring.sideChangeDue {
      Button {
        scoring.confirmSideChange()
      } label: {
        Text("Switch")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(DunaWatchPalette.ink)
          .padding(.horizontal, 10)
          .padding(.vertical, 4)
          .background(Capsule().fill(DunaWatchPalette.attention))
          .fixedSize()
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Switch sides")
    } else {
      HStack(spacing: 4) {
        if scoring.isFilming {
          Circle().fill(DunaWatchPalette.live).frame(width: 6, height: 6)
          TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(elapsed(scoring.elapsedSeconds(at: context.date)))
              .font(DunaWatchType.number(12))
          }
        } else {
          Text("SET \(scoring.currentSetIndex + 1)")
            .font(DunaWatchType.label(10))
            .foregroundStyle(DunaWatchPalette.secondary)
        }
        SyncGlyph()
      }
      .fixedSize()
    }
  }

  private func elapsed(_ seconds: Int) -> String {
    String(format: "%d:%02d", seconds / 60, seconds % 60)
  }
}

/// The iPhone link: green when in step, amber with the number of changes
/// waiting while the phone is out of range.
struct SyncGlyph: View {
  @EnvironmentObject private var scoring: WatchScoringStore

  var body: some View {
    let waiting = scoring.pendingCount > 0
    HStack(spacing: 2) {
      Image(systemName: "iphone")
        .font(.system(size: 10, weight: .semibold))
      if waiting {
        Text("\(scoring.pendingCount)")
          .font(DunaWatchType.number(9))
      }
    }
    .foregroundStyle(waiting ? DunaWatchPalette.attention : Color.green)
    .accessibilityLabel(waiting ? "\(scoring.pendingCount) changes waiting for iPhone" : "In step with iPhone")
  }
}

struct AlertBanner: View {
  let text: String
  let color: Color

  var body: some View {
    HStack(spacing: 4) {
      Image(systemName: "exclamationmark.triangle.fill")
        .font(.system(size: 10, weight: .bold))
      Text(text)
        .font(.system(size: 11, weight: .semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
    .foregroundStyle(color == DunaWatchPalette.attention ? DunaWatchPalette.ink : .white)
    .padding(.horizontal, 8)
    .padding(.vertical, 3)
    .background(Capsule().fill(color))
  }
}

struct ToastView: View {
  let toast: WatchToast

  var body: some View {
    VStack(spacing: 1) {
      HStack(spacing: 4) {
        if let symbol { Image(systemName: symbol).font(.system(size: 11, weight: .bold)) }
        Text(toast.title)
          .font(.system(size: 13, weight: .semibold))
          .lineLimit(1)
          .minimumScaleFactor(0.75)
      }
      if let detail = toast.detail {
        Text(detail)
          .font(.system(size: 11))
          .foregroundStyle(DunaWatchPalette.secondary)
          .lineLimit(1)
          .minimumScaleFactor(0.75)
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 5)
    .background(Capsule().fill(Color(white: 0.16)))
    .overlay(Capsule().stroke(accent.opacity(0.7), lineWidth: 1))
    .accessibilityAddTraits(.updatesFrequently)
  }

  private var symbol: String? {
    switch toast.kind {
    case .point: return nil
    case .undo: return "arrow.uturn.backward"
    case .highlight: return "star.fill"
    case .synced: return "checkmark"
    case .info: return nil
    case .failure: return "exclamationmark.circle"
    }
  }

  private var accent: Color {
    switch toast.kind {
    case .point(let side): return DunaWatchPalette.team(side)
    case .highlight: return DunaWatchPalette.teamA
    case .synced: return .green
    case .failure: return DunaWatchPalette.attention
    default: return DunaWatchPalette.quiet
    }
  }
}

// MARK: - Who serves

struct ServerPickerView: View {
  enum Mode { case matchStart, nextSet, correction }

  @EnvironmentObject private var scoring: WatchScoringStore
  @Environment(\.dismiss) private var dismiss
  let mode: Mode
  @State private var showOtherTeam = false

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        if mode == .nextSet && scoring.betweenSets {
          setResult
        }
        Text(title)
          .font(.system(size: 15, weight: .semibold))
          .multilineTextAlignment(.center)
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
          ForEach(choices, id: \.self) { choice in
            Button {
              scoring.chooseServer(choice)
              if mode == .correction { dismiss() }
            } label: {
              VStack(spacing: 3) {
                PlayerDisc(
                  name: scoring.name(of: choice),
                  initials: scoring.initials(scoring.name(of: choice)),
                  color: DunaWatchPalette.team(choice.side),
                  size: 36,
                  isServer: scoring.server == choice && mode == .correction,
                  badgeOnLeading: false
                )
                Text(scoring.name(of: choice))
                  .font(.system(size: 12, weight: .medium))
                  .lineLimit(1)
                  .minimumScaleFactor(0.7)
              }
              .frame(maxWidth: .infinity, minHeight: 64)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(scoring.name(of: choice)) serves")
          }
        }
        if mode == .nextSet {
          Button(showOtherTeam ? "Show \(openingTeamName)" : "Other team serves") {
            showOtherTeam.toggle()
          }
          .font(.system(size: 12))
          if scoring.canUndo {
            Button("Undo last point") { scoring.undoLastPoint() }
              .font(.system(size: 12))
          }
        }
      }
      .padding(.horizontal, 4)
    }
  }

  private var setResult: some View {
    let finished = scoring.current
    let winner = finished.a > finished.b ? scoring.teamA : scoring.teamB
    return VStack(spacing: 2) {
      Text("SET \(scoring.currentSetIndex + 1) WON")
        .font(DunaWatchType.label(10))
        .foregroundStyle(DunaWatchPalette.secondary)
      Text(winner)
        .font(.system(size: 14, weight: .semibold))
        .lineLimit(1)
      Text("\(finished.a)–\(finished.b)")
        .font(DunaWatchType.number(24))
    }
  }

  private var title: String {
    switch mode {
    case .matchStart: return "Who serves first?"
    case .nextSet:
      let next = scoring.betweenSets ? scoring.currentSetIndex + 2 : scoring.currentSetIndex + 1
      return "Who serves set \(next)?"
    case .correction: return "Who serves now?"
    }
  }

  private var openingSide: String {
    scoring.betweenSets ? scoring.nextSetOpeningSide : scoring.nextSetOpeningSideForCurrent
  }

  private var openingTeamName: String {
    openingSide == "A" ? scoring.teamA : scoring.teamB
  }

  private var choices: [WatchServer] {
    switch mode {
    case .matchStart, .correction:
      return [
        WatchServer(side: "A", player: 0), WatchServer(side: "A", player: 1),
        WatchServer(side: "B", player: 0), WatchServer(side: "B", player: 1),
      ]
    case .nextSet:
      let side = showOtherTeam ? (openingSide == "A" ? "B" : "A") : openingSide
      return [WatchServer(side: side, player: 0), WatchServer(side: side, player: 1)]
    }
  }
}

// MARK: - Match complete

struct MatchCompleteView: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  @State private var confirmingNewMatch = false

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Text("MATCH WON")
          .font(DunaWatchType.label(10))
          .foregroundStyle(DunaWatchPalette.secondary)
        teamLine("A")
        teamLine("B")
        HStack(spacing: 4) {
          SyncGlyph()
          Text(scoring.pendingCount == 0 ? "On your iPhone" : "Syncs when iPhone is back in range")
            .font(.system(size: 11))
            .foregroundStyle(DunaWatchPalette.secondary)
            .multilineTextAlignment(.center)
        }
        Button("New match") { confirmingNewMatch = true }
        if scoring.canUndo {
          Button("Undo last point") { scoring.undoLastPoint() }
            .font(.system(size: 13))
        }
      }
    }
    .confirmationDialog("Start a new match?", isPresented: $confirmingNewMatch) {
      Button("New match", role: .destructive) { scoring.reset() }
    }
  }

  private func teamLine(_ side: String) -> some View {
    let won = (side == "A" ? scoring.setsWonA : scoring.setsWonB) > (side == "A" ? scoring.setsWonB : scoring.setsWonA)
    let players = scoring.players(of: side)
    let sets = scoring.sets.filter { $0.a + $0.b > 0 }
    return HStack(spacing: 6) {
      HStack(spacing: -6) {
        ForEach(0..<2, id: \.self) { index in
          PlayerDisc(
            name: players[index],
            initials: scoring.initials(players[index]),
            color: DunaWatchPalette.team(side),
            size: 22,
            isServer: false,
            badgeOnLeading: false
          )
        }
      }
      if won {
        Image(systemName: "checkmark.circle.fill")
          .font(.system(size: 13))
          .foregroundStyle(.green)
          .accessibilityLabel("Winner")
      }
      Spacer(minLength: 2)
      ForEach(Array(sets.enumerated()), id: \.offset) { _, set in
        Text("\(side == "A" ? set.a : set.b)")
          .font(DunaWatchType.number(16))
          .foregroundStyle(won ? .white : DunaWatchPalette.secondary)
      }
    }
  }
}

// MARK: - Camera

struct CameraView: View {
  @EnvironmentObject private var scoring: WatchScoringStore

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        if scoring.isVisionActive, let image = scoring.previewImage {
          ZStack(alignment: .topLeading) {
            Image(uiImage: image)
              .resizable()
              .aspectRatio(16 / 9, contentMode: .fill)
              .frame(maxWidth: .infinity)
              .clipped()
              .overlay(alignmentBox)
            HStack(spacing: 3) {
              if scoring.liveFrames {
                Circle().fill(DunaWatchPalette.live).frame(width: 5, height: 5)
                Text("LIVE").font(DunaWatchType.label(8))
              }
            }
            .padding(4)
            if scoring.scoreOverlay {
              Text("\(scoring.current.a) – \(scoring.current.b)")
                .font(DunaWatchType.number(10))
                .padding(.horizontal, 4)
                .background(Color.black.opacity(0.6))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                .padding(4)
            }
          }
          .aspectRatio(16 / 9, contentMode: .fit)
          .clipShape(RoundedRectangle(cornerRadius: 8))
          .accessibilityLabel("Live view from your iPhone camera")
          HStack {
            zoomButton("minus", step: -1, label: "Zoom out")
            Button("1x") { scoring.zoom(0) }
              .font(DunaWatchType.number(13))
              .accessibilityLabel("Back to 1x")
            zoomButton("plus", step: 1, label: "Zoom in")
          }
          Text("Line up the far baseline inside the box.")
            .font(.system(size: 12))
            .multilineTextAlignment(.center)
          Text("\(scoring.previewQuality) · \(scoring.previewScore)/100")
            .font(.system(size: 11))
            .foregroundStyle(scoring.previewAcceptable ? Color.green : DunaWatchPalette.attention)
        } else {
          Image(systemName: "video.slash")
            .font(.system(size: 26))
            .foregroundStyle(DunaWatchPalette.secondary)
          Text("Start Duna Vision on iPhone")
            .font(.system(size: 14, weight: .semibold))
            .multilineTextAlignment(.center)
          Text("The camera view appears here while the phone films.")
            .font(.system(size: 12))
            .foregroundStyle(DunaWatchPalette.secondary)
            .multilineTextAlignment(.center)
        }
      }
    }
    .task {
      // Keep the phone's fast frames coming while this view is open.
      while !Task.isCancelled {
        scoring.setLiveCamera(true)
        try? await Task.sleep(for: .seconds(4))
      }
    }
    .onDisappear { scoring.setLiveCamera(false) }
  }

  private var alignmentBox: some View {
    GeometryReader { proxy in
      RoundedRectangle(cornerRadius: 2)
        .stroke(Color.white.opacity(0.85), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
        .frame(width: proxy.size.width * 0.7, height: proxy.size.height * 0.22)
        .position(x: proxy.size.width / 2, y: proxy.size.height * 0.36)
    }
    .accessibilityHidden(true)
  }

  private func zoomButton(_ symbol: String, step: Int, label: String) -> some View {
    Button {
      scoring.zoom(step)
    } label: {
      Image(systemName: symbol)
    }
    .accessibilityLabel(label)
  }
}

// MARK: - Match screen

struct MatchSheet: View {
  @EnvironmentObject private var scoring: WatchScoringStore
  @Environment(\.dismiss) private var dismiss
  @State private var confirmingNewMatch = false

  var body: some View {
    List {
      if !scoring.serveOrder.isEmpty {
        Section("Serve order") {
          ForEach(Array(scoring.serveOrder.enumerated()), id: \.offset) { index, server in
            HStack(spacing: 6) {
              PlayerDisc(
                name: scoring.name(of: server),
                initials: scoring.initials(scoring.name(of: server)),
                color: DunaWatchPalette.team(server.side),
                size: 20,
                isServer: false,
                badgeOnLeading: false
              )
              Text(scoring.name(of: server))
                .lineLimit(1)
              Spacer(minLength: 2)
              if index == 0 {
                Text("SERVING")
                  .font(DunaWatchType.label(8))
                  .foregroundStyle(DunaWatchPalette.ink)
                  .padding(.horizontal, 5)
                  .padding(.vertical, 2)
                  .background(Capsule().fill(DunaWatchPalette.team(server.side)))
              }
            }
          }
          NavigationLink("Change server") {
            ServerPickerView(mode: .correction)
          }
        }
      }
      if scoring.isVisionActive {
        Section {
          Toggle("Score on video", isOn: Binding(
            get: { scoring.scoreOverlay },
            set: { scoring.setScoreOverlay($0) }
          ))
          .disabled(scoring.officialScoring)
          NavigationLink("Last rally") { LastRallyView() }
        } footer: {
          Text(scoring.officialScoring
            ? "Off: official live scoring is on."
            : "Draws the score on recordings and live streams.")
        }
      }
      Section {
        if !scoring.currentSetComplete && scoring.current.a != scoring.current.b {
          Button("End set \(scoring.currentSetIndex + 1)") {
            if scoring.endCurrentSet() { dismiss() }
          }
        }
        Button("New match", role: .destructive) { confirmingNewMatch = true }
      }
      Section("Swipes") {
        Label("Up: point \(scoring.teamA)", systemImage: "arrow.up")
        Label("Down: point \(scoring.teamB)", systemImage: "arrow.down")
        Label("Left: undo", systemImage: "arrow.left")
        Label("Right: highlight", systemImage: "arrow.right")
      }
      .font(.system(size: 13))
    }
    .navigationTitle("Match")
    .confirmationDialog("Start a new match?", isPresented: $confirmingNewMatch) {
      Button("New match", role: .destructive) {
        scoring.reset()
        dismiss()
      }
    }
  }
}

struct LastRallyView: View {
  @EnvironmentObject private var scoring: WatchScoringStore

  var body: some View {
    List {
      Section {
        VStack(alignment: .leading, spacing: 2) {
          Text(scoring.lastRallyLabel)
            .font(.system(size: 14, weight: .semibold))
          if let server = scoring.lastRallyServer {
            Text("\(server) served")
              .font(.system(size: 12))
              .foregroundStyle(DunaWatchPalette.secondary)
          }
          if let seconds = scoring.lastRallyElapsedSeconds {
            Text(String(format: "%d:%02d into the film", seconds / 60, seconds % 60))
              .font(DunaWatchType.number(12))
              .foregroundStyle(DunaWatchPalette.secondary)
          }
        }
      }
      Button("Flag for coach review") { scoring.flagLastRallyForReview() }
      Button(scoring.captureMode == "live" ? "Replay last 10 s" : "Mark for replay") {
        scoring.requestReplay()
      }
    }
    .navigationTitle("Last rally")
  }
}
