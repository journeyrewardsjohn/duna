import Foundation
import WatchConnectivity
import WatchKit

struct WatchSetScore: Codable, Hashable {
  var a: Int = 0
  var b: Int = 0
}

/// Who is serving: a side ("A" or "B") and which of its two players (0, 1).
struct WatchServer: Hashable {
  var side: String
  var player: Int
}

/// Everything one point changes, so undo puts all of it back.
private struct WatchPointHistory {
  let eventID: String
  let winner: String
  let before: [WatchSetScore]
  let beforeServer: WatchServer?
  let beforeLastServer: [String: Int]
  let beforeAwaitingServer: Bool
}

/// A short message that slides in over the face and fades away.
struct WatchToast: Equatable, Identifiable {
  enum Kind: Equatable {
    case point(side: String)
    case undo
    case highlight
    case synced
    case info
    case failure
  }

  let id = UUID()
  let kind: Kind
  let title: String
  let detail: String?
}

/// The Watch scorer (watchOS 10). It keeps the score, the serve and the serve
/// order on the wrist, and keeps the iPhone in step without being asked:
/// while Duna Vision films, every swipe goes to the phone as an event with
/// its own id (queued while out of range, sent once, applied once); without
/// a film, the latest score rides in the Watch's application context, which
/// watchOS delivers on its own as soon as the phone is back in range.
///
/// The four swipes never change: up = point to A, down = point to B,
/// left = undo, right = highlight.
@MainActor
final class WatchScoringStore: NSObject, ObservableObject, WCSessionDelegate {
  // Match
  @Published var sessionID: String?
  @Published var videoID: String?
  @Published var matchID: String?
  @Published var captureMode = "record"
  @Published var teamA = "Team A"
  @Published var teamB = "Team B"
  @Published var playersA: [String] = []
  @Published var playersB: [String] = []
  @Published var sets: [WatchSetScore] = [WatchSetScore()]
  @Published var server: WatchServer?
  /// The next point waits for someone to say who serves: at the start of the
  /// match and after each set.
  @Published var awaitingServer = true
  @Published var sessionStatus = "setup"
  @Published var sideChangeDue = false
  @Published var toast: WatchToast?

  // Sync with the iPhone
  @Published var phoneReachable = false
  @Published var pendingCount = 0

  // Film and stream
  @Published var scoreOverlay = false
  @Published var officialScoring = false
  @Published var previewImage: UIImage?
  @Published var previewQuality = "Waiting for camera"
  @Published var previewScore = 0
  @Published var previewAcceptable = false
  @Published var previewPartial = false
  @Published var previewCapturedAt: Date?
  @Published var liveFrames = false
  @Published var lastRallyLabel = "No rally yet"
  @Published var lastRallyServer: String?
  @Published var lastRallyElapsedSeconds: Int?
  @Published var captureHealthState = "preview"
  @Published var cameraActive = false
  @Published var captureAlertMessage: String?
  @Published var captureDeviceBatteryPercent = -1
  @Published var captureDeviceCharging = false

  private var recordingStartedAt: Date?
  private var latestLocalScoreAt: Date?
  private var lastRallyEventID: String?
  private var pointHistory: [WatchPointHistory] = []
  /// The player of each side who served last in this set; the other one
  /// serves the side's next turn (beach: A1, B1, A2, B2).
  private var lastServer: [String: Int] = [:]
  /// The side that served first in each set; the other side opens the next.
  private var openingSide: [Int: String] = [:]
  private var setsToWin = 2
  private var maximumSets = 3
  private var pointTargets = [21, 21, 15]
  private var winBy = 2
  private var hardCaps = [0, 0, 0]
  private var sideSwitchIntervals = [7, 7, 5]
  private var pendingPayloads: [[String: Any]] = []
  private var pendingDeliveryIDs: Set<String> = []
  private var backgroundQueuedIDs: Set<String> = []
  private var draftID = UUID().uuidString
  private var draftRevision = 0
  private var draftSentRevision = 0
  private var draftAckedRevision = 0
  private var highlightCount = 0

  override init() {
    super.init()
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    session.delegate = self
    session.activate()
  }

  // MARK: - Derived state

  private func wins(_ side: String) -> Int {
    sets.enumerated().reduce(0) { total, item in
      guard isComplete(item.element, at: item.offset) else { return total }
      let won = side == "A" ? item.element.a > item.element.b : item.element.b > item.element.a
      return total + (won ? 1 : 0)
    }
  }

  var currentSetIndex: Int { max(sets.count - 1, 0) }
  var current: WatchSetScore { sets[currentSetIndex] }
  var setsWonA: Int { wins("A") }
  var setsWonB: Int { wins("B") }
  var matchComplete: Bool { setsWonA >= setsToWin || setsWonB >= setsToWin }
  var currentSetComplete: Bool { isComplete(current, at: currentSetIndex) }
  /// A set has just been won and the match goes on: the Watch shows the
  /// set result and asks who serves the next set.
  var betweenSets: Bool { currentSetComplete && !matchComplete }
  var isVisionActive: Bool { sessionID != nil && sessionStatus != "ended" }
  var isFilming: Bool { isVisionActive && sessionStatus == "recording" }
  var captureDeviceBatteryCritical: Bool {
    captureDeviceBatteryPercent >= 0 &&
      captureDeviceBatteryPercent <= 3 &&
      !captureDeviceCharging
  }
  var captureInterrupted: Bool {
    isVisionActive &&
      ["interrupted", "failed", "obscured"].contains(captureHealthState)
  }
  var serving: String? { server?.side }
  /// Which side opens the next set: the side that did not open this one.
  var nextSetOpeningSide: String {
    (openingSide[currentSetIndex] ?? "A") == "A" ? "B" : "A"
  }

  func players(of side: String) -> [String] {
    let named = side == "A" ? playersA : playersB
    if named.count >= 2 { return Array(named.prefix(2)) }
    let team = side == "A" ? teamA : teamB
    let split = Self.splitTeam(team)
    if split.count >= 2 { return Array(split.prefix(2)) }
    let fallback = named.first ?? split.first ?? team
    return [fallback, "\(side == "A" ? "A" : "B")2"]
  }

  func name(of server: WatchServer) -> String {
    let list = players(of: server.side)
    return list.indices.contains(server.player) ? list[server.player] : server.side
  }

  func initials(_ name: String) -> String {
    let parts = name.split(whereSeparator: { $0 == " " || $0 == "-" })
    let letters = parts.prefix(2).compactMap { $0.first }.map(String.init)
    let joined = letters.joined()
    return joined.isEmpty ? "?" : joined.uppercased()
  }

  /// The serve order for this set, starting with whoever serves now:
  /// alternating sides, each side alternating its players.
  var serveOrder: [WatchServer] {
    guard let server else { return [] }
    let other = server.side == "A" ? "B" : "A"
    let otherNext = lastServer[other].map { 1 - $0 } ?? 0
    return [
      server,
      WatchServer(side: other, player: otherNext),
      WatchServer(side: server.side, player: 1 - server.player),
      WatchServer(side: other, player: 1 - otherNext),
    ]
  }

  /// Who serves after a rally won by `winner`: the same player when the
  /// serving side wins it; on a side-out, the other player from the one who
  /// served that side's last turn (the first time, its first player).
  static func nextServer(
    after winner: String,
    current: WatchServer?,
    lastServer: [String: Int]
  ) -> WatchServer {
    if let current, current.side == winner { return current }
    let player = lastServer[winner].map { 1 - $0 } ?? 0
    return WatchServer(side: winner, player: player)
  }

  static func splitTeam(_ team: String) -> [String] {
    team
      .components(separatedBy: CharacterSet(charactersIn: "/&"))
      .map { $0.trimmingCharacters(in: .whitespaces) }
      .filter { !$0.isEmpty }
  }

  // MARK: - Swipes

  func addPoint(to side: String) {
    guard
      sessionStatus != "ended",
      side == "A" || side == "B",
      !matchComplete,
      !betweenSets
    else { return }
    if awaitingServer {
      // A swipe before anyone picked the server: the side that opens the
      // set serves with its first player, and Change server can fix it.
      let opening = nextSetOpeningSideForCurrent
      chooseServer(WatchServer(side: opening, player: 0), announce: false)
    }
    let before = sets
    let beforeServer = server
    let beforeLastServer = lastServer
    if side == "A" {
      sets[currentSetIndex].a += 1
    } else {
      sets[currentSetIndex].b += 1
    }
    let rallyServer = server
    let next = Self.nextServer(after: side, current: server, lastServer: lastServer)
    let sideOut = next.side != beforeServer?.side
    server = next
    lastServer[next.side] = next.player
    let eventID = UUID().uuidString
    pointHistory.append(
      WatchPointHistory(
        eventID: eventID,
        winner: side,
        before: before,
        beforeServer: beforeServer,
        beforeLastServer: beforeLastServer,
        beforeAwaitingServer: false
      )
    )
    lastRallyEventID = eventID
    lastRallyElapsedSeconds = elapsedSeconds()
    lastRallyServer = rallyServer.map { name(of: $0) }
    lastRallyLabel = "Point · \(side == "A" ? teamA : teamB)"
    sideChangeDue = shouldSwitchSides()
    if currentSetComplete { awaitingServer = !matchComplete }
    let serverName = name(of: next)
    show(
      .point(side: side),
      title: "+1 \(side == "A" ? teamA : teamB)",
      detail: sideOut ? "Side-out · \(serverName) serves" : "\(serverName) serves again"
    )
    var payload: [String: Any] = ["nextServer": serverPayload(next)]
    if let rallyServer { payload["server"] = serverPayload(rallyServer) }
    emitVisionEvent(
      eventID: eventID,
      eventType: "rally-won",
      winnerSide: side,
      eventPayload: payload
    )
    if sideChangeDue {
      emitVisionEvent(
        eventID: UUID().uuidString,
        eventType: "side-change",
        label: "Side-switch checkpoint"
      )
    }
    syncDraft()
    if matchComplete {
      WKInterfaceDevice.current().play(.success)
    } else if currentSetComplete {
      WKInterfaceDevice.current().play(.notification)
    } else if sideChangeDue {
      WKInterfaceDevice.current().play(.retry)
    } else {
      WKInterfaceDevice.current().play(.click)
    }
  }

  /// The side that opens the current set when nobody has picked yet.
  var nextSetOpeningSideForCurrent: String {
    guard currentSetIndex > 0 else { return "A" }
    let previous = openingSide[currentSetIndex - 1] ?? "A"
    return previous == "A" ? "B" : "A"
  }

  func undoLastPoint() {
    guard sessionStatus != "ended", let point = pointHistory.popLast() else {
      show(.failure, title: "Nothing to undo", detail: nil)
      WKInterfaceDevice.current().play(.failure)
      return
    }
    // Undo across a set boundary: drop the empty set that was opened.
    sets = point.before
    server = point.beforeServer
    lastServer = point.beforeLastServer
    awaitingServer = point.beforeAwaitingServer
    openingSide = openingSide.filter { $0.key <= currentSetIndex }
    sideChangeDue = shouldSwitchSides()
    show(.undo, title: "Point undone", detail: server.map { "\(name(of: $0)) serves" })
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "undo",
      targetEventID: point.eventID
    )
    syncDraft()
    WKInterfaceDevice.current().play(.directionDown)
  }

  /// Right swipe. While filming it marks the moment in the film as a
  /// highlight; without a film it is kept with the score.
  func markHighlight() {
    highlightCount += 1
    show(
      .highlight,
      title: "Highlight saved",
      detail: isVisionActive ? "Marked in the film" : "Kept with this match"
    )
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "favorite",
      label: "Highlight"
    )
    syncDraft()
    WKInterfaceDevice.current().play(.success)
  }

  // MARK: - Serve

  /// Picks who serves: at the start of the match, at the start of a set
  /// (which opens it), or as a correction from the Match screen.
  func chooseServer(_ choice: WatchServer, announce: Bool = true) {
    guard sessionStatus != "ended", !matchComplete else { return }
    if betweenSets && sets.count < maximumSets {
      let endedSet = currentSetIndex + 1
      sets.append(WatchSetScore())
      lastServer = [:]
      sideChangeDue = false
      emitVisionEvent(
        eventID: UUID().uuidString,
        eventType: "set-ended",
        label: "Set \(endedSet) ended"
      )
    }
    if awaitingServer || current.a + current.b == 0 {
      openingSide[currentSetIndex] = choice.side
    }
    server = choice
    lastServer[choice.side] = choice.player
    awaitingServer = false
    if announce {
      show(.info, title: "\(name(of: choice)) serves", detail: nil)
      WKInterfaceDevice.current().play(.start)
    }
    syncDraft()
  }

  // MARK: - Film, stream and camera

  func requestReplay() {
    guard isVisionActive else {
      show(.failure, title: "Start Duna Vision on iPhone", detail: nil)
      WKInterfaceDevice.current().play(.failure)
      return
    }
    show(
      .info,
      title: captureMode == "live" ? "Replay sent" : "Marked for replay",
      detail: "Last 10 seconds"
    )
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "review-marker",
      label: "Watch asked for a replay of the last 10 seconds",
      eventPayload: ["command": "watch-replay", "durationSeconds": 10]
    )
    WKInterfaceDevice.current().play(.success)
  }

  func flagLastRallyForReview() {
    guard isVisionActive, let lastRallyEventID else {
      show(.failure, title: "Score a rally first", detail: nil)
      WKInterfaceDevice.current().play(.failure)
      return
    }
    show(.info, title: "Flagged for coach review", detail: nil)
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "review-marker",
      label: "Watch asked to review this rally",
      eventPayload: ["targetRallyId": lastRallyEventID]
    )
    WKInterfaceDevice.current().play(.success)
  }

  func confirmSideChange() {
    guard sessionStatus != "ended" else { return }
    sideChangeDue = false
    show(.info, title: "Sides switched", detail: nil)
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "side-change",
      label: "Sides changed"
    )
    WKInterfaceDevice.current().play(.directionUp)
  }

  /// The score drawn over the film or stream. Off, and locked off, while
  /// someone else keeps the official live score.
  func setScoreOverlay(_ on: Bool) {
    guard !officialScoring || !on else { return }
    scoreOverlay = on
    sendEphemeral(["type": "duna.watchPreference", "scoreOverlay": on], queueIfAway: true)
  }

  /// Opens or closes the live camera view; while open the phone streams
  /// frames several times a second. The view renews this every few seconds.
  func setLiveCamera(_ open: Bool) {
    if !open { liveFrames = false }
    sendEphemeral(["type": "duna.cameraCommand", "livePreview": open], queueIfAway: false)
  }

  func zoom(_ step: Int) {
    sendEphemeral(["type": "duna.cameraCommand", "zoomStep": step], queueIfAway: false)
    WKInterfaceDevice.current().play(.click)
  }

  // MARK: - Match lifecycle

  @discardableResult
  func endCurrentSet() -> Bool {
    guard sessionStatus != "ended", !currentSetComplete, !matchComplete,
      current.a != current.b, sets.count < maximumSets
    else { return false }
    // The scorer ends a set early (a forfeit or a shortened set): the next
    // set opens and asks who serves.
    let endedSet = currentSetIndex + 1
    sets.append(WatchSetScore())
    lastServer = [:]
    awaitingServer = true
    sideChangeDue = false
    show(.info, title: "Set \(endedSet) ended", detail: nil)
    emitVisionEvent(
      eventID: UUID().uuidString,
      eventType: "set-ended",
      label: "Set \(endedSet) ended"
    )
    syncDraft()
    WKInterfaceDevice.current().play(.success)
    return true
  }

  func reset() {
    if !isVisionActive {
      sessionID = nil
      videoID = nil
      matchID = nil
      sessionStatus = "setup"
      captureMode = "record"
      recordingStartedAt = nil
    }
    sets = [WatchSetScore()]
    server = nil
    awaitingServer = true
    lastServer = [:]
    openingSide = [:]
    pointHistory = []
    highlightCount = 0
    sideChangeDue = false
    lastRallyEventID = nil
    lastRallyElapsedSeconds = nil
    lastRallyServer = nil
    lastRallyLabel = "No rally yet"
    latestLocalScoreAt = nil
    draftID = UUID().uuidString
    draftRevision = 0
    draftSentRevision = 0
    draftAckedRevision = 0
    updatePendingCount()
  }

  var canUndo: Bool { !pointHistory.isEmpty }

  func elapsedSeconds(at date: Date = Date()) -> Int {
    elapsedMilliseconds(at: date) / 1_000
  }

  // MARK: - Toasts

  private func show(_ kind: WatchToast.Kind, title: String, detail: String?) {
    let next = WatchToast(kind: kind, title: title, detail: detail)
    toast = next
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
      if self?.toast?.id == next.id { self?.toast = nil }
    }
  }

  // MARK: - Sync: film events

  private func serverPayload(_ server: WatchServer) -> [String: Any] {
    ["side": server.side, "player": server.player, "name": name(of: server)]
  }

  private func emitVisionEvent(
    eventID: String,
    eventType: String,
    winnerSide: String? = nil,
    targetEventID: String? = nil,
    label: String? = nil,
    eventPayload: [String: Any]? = nil
  ) {
    guard isVisionActive, let sessionID else { return }
    let now = Date()
    if eventType == "rally-won" || eventType == "undo" || eventType == "set-ended" {
      latestLocalScoreAt = now
    }
    var payload: [String: Any] = [
      "type": "duna.visionEvent",
      "eventId": eventID,
      "sessionId": sessionID,
      "source": "apple-watch",
      "eventType": eventType,
      "elapsedMs": min(43_200_000, elapsedMilliseconds(at: now)),
      "occurredAt": ISO8601DateFormatter().string(from: now),
      "score": scorePayload(),
    ]
    if let matchID { payload["matchId"] = matchID }
    if let winnerSide { payload["winnerSide"] = winnerSide }
    if let targetEventID { payload["targetEventId"] = targetEventID }
    if let label { payload["label"] = label }
    if let eventPayload { payload["payload"] = eventPayload }
    send(payload)
  }

  private func scorePayload() -> [String: Any] {
    var payload: [String: Any] = [
      "setIndex": currentSetIndex,
      "sets": sets.map { ["a": $0.a, "b": $0.b] },
      "status": matchComplete ? "complete" : "live",
    ]
    if let serving { payload["serving"] = serving }
    return payload
  }

  private func send(_ payload: [String: Any]) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated else {
      enqueuePending(payload)
      session.activate()
      return
    }
    deliver(payload, through: session)
  }

  private func deliver(_ payload: [String: Any], through session: WCSession) {
    if let deliveryID = payloadIdentifier(payload) {
      pendingDeliveryIDs.insert(deliveryID)
      updatePendingCount()
    }
    if session.isReachable {
      session.sendMessage(payload) { [weak self] receipt in
        Task { @MainActor in
          self?.applyReceipt(receipt)
        }
      } errorHandler: { [weak self] _ in
        Task { @MainActor in
          self?.queueBackgroundDelivery(payload, through: session)
        }
      }
      scheduleBackgroundFallback(for: payload, through: session)
    } else {
      queueBackgroundDelivery(payload, through: session)
    }
  }

  private func scheduleBackgroundFallback(
    for payload: [String: Any],
    through session: WCSession
  ) {
    guard let identifier = payloadIdentifier(payload) else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
      guard
        let self,
        self.pendingDeliveryIDs.contains(identifier),
        !self.backgroundQueuedIDs.contains(identifier)
      else {
        return
      }
      self.queueBackgroundDelivery(payload, through: session)
    }
  }

  private func queueBackgroundDelivery(
    _ payload: [String: Any],
    through session: WCSession
  ) {
    guard session.activationState == .activated else {
      enqueuePending(payload)
      session.activate()
      return
    }
    if let identifier = payloadIdentifier(payload) {
      guard backgroundQueuedIDs.insert(identifier).inserted else { return }
    }
    // watchOS keeps this queue across launches and delivers it in order
    // once the phone is reachable; the phone ignores a repeated event id.
    session.transferUserInfo(payload)
  }

  private func enqueuePending(_ payload: [String: Any]) {
    if let identifier = payloadIdentifier(payload),
      pendingPayloads.contains(where: { payloadIdentifier($0) == identifier })
    {
      return
    }
    pendingPayloads.append(payload)
    updatePendingCount()
  }

  private func flushPendingPayloads() {
    guard
      WCSession.isSupported(),
      WCSession.default.activationState == .activated,
      !pendingPayloads.isEmpty
    else {
      return
    }
    let queued = pendingPayloads
    pendingPayloads.removeAll()
    for payload in queued {
      deliver(payload, through: WCSession.default)
    }
  }

  private func payloadIdentifier(_ payload: [String: Any]) -> String? {
    (payload["eventId"] as? String) ?? (payload["draftId"] as? String)
  }

  // MARK: - Sync: a score kept without a film

  /// Keeps the phone's copy of a score kept on the Watch alone current. The
  /// application context holds only the latest copy and watchOS delivers it
  /// on its own once the phone is reachable; while reachable it is also sent
  /// at once. The phone offers to save it only once the match is finished.
  private func syncDraft() {
    guard !isVisionActive, WCSession.isSupported() else { return }
    guard sets.contains(where: { $0.a + $0.b > 0 }) || highlightCount > 0 else {
      return
    }
    draftRevision += 1
    let formatter = ISO8601DateFormatter()
    var payload: [String: Any] = [
      "type": "duna.scoreDraft",
      "draftId": draftID,
      "revision": draftRevision,
      "source": "apple-watch",
      "status": matchComplete ? "complete" : "live",
      "teamA": teamA,
      "teamB": teamB,
      "playersA": players(of: "A"),
      "playersB": players(of: "B"),
      "sets": sets.filter { $0.a + $0.b > 0 }.map { ["a": $0.a, "b": $0.b] },
      "highlights": highlightCount,
      "capturedAt": formatter.string(from: Date()),
    ]
    if let matchID { payload["matchId"] = matchID }
    let session = WCSession.default
    guard session.activationState == .activated else {
      session.activate()
      updatePendingCount()
      return
    }
    try? session.updateApplicationContext(payload)
    draftSentRevision = draftRevision
    if session.isReachable {
      let revision = draftRevision
      session.sendMessage(payload) { [weak self] receipt in
        Task { @MainActor in
          if receipt["accepted"] as? Bool == true {
            self?.draftAcknowledged(revision)
          }
        }
      } errorHandler: { _ in
        // The application context still carries it.
      }
    }
    updatePendingCount()
  }

  private func draftAcknowledged(_ revision: Int) {
    draftAckedRevision = max(draftAckedRevision, revision)
    updatePendingCount()
  }

  private func updatePendingCount() {
    let draftPending = draftRevision > draftAckedRevision ? 1 : 0
    let next = pendingDeliveryIDs.count + pendingPayloads.count + draftPending
    let caughtUp = pendingCount > 0 && next == 0
    pendingCount = next
    if caughtUp && toast == nil {
      show(.synced, title: "Caught up with iPhone", detail: nil)
    }
  }

  private func applyReceipt(_ receipt: [String: Any]) {
    guard receipt["type"] as? String == "duna.watchReceipt" else { return }
    if let draftId = receipt["draftId"] as? String {
      if draftId == draftID, receipt["accepted"] as? Bool == true {
        draftAcknowledged(draftSentRevision)
      }
      return
    }
    if let identifier = receipt["eventId"] as? String {
      pendingDeliveryIDs.remove(identifier)
      backgroundQueuedIDs.remove(identifier)
    }
    updatePendingCount()
    if receipt["accepted"] as? Bool != true,
      let message = receipt["message"] as? String,
      message != "iPhone already received this action"
    {
      show(.failure, title: message, detail: nil)
      WKInterfaceDevice.current().play(.failure)
    }
  }

  // MARK: - Rules

  private func shouldSwitchSides() -> Bool {
    guard !matchComplete, !currentSetComplete else { return false }
    let interval = value(in: sideSwitchIntervals, at: currentSetIndex) ?? 0
    guard interval > 0 else { return false }
    let total = current.a + current.b
    return total > 0 && total % interval == 0
  }

  private func elapsedMilliseconds(at date: Date) -> Int {
    guard let recordingStartedAt else { return 0 }
    return max(0, Int(date.timeIntervalSince(recordingStartedAt) * 1_000))
  }

  private func isComplete(_ set: WatchSetScore, at setIndex: Int) -> Bool {
    let target = value(in: pointTargets, at: setIndex) ?? 21
    let hardCap = value(in: hardCaps, at: setIndex) ?? 0
    let leading = max(set.a, set.b)
    return (leading >= target && abs(set.a - set.b) >= winBy) || (hardCap > 0 && leading >= hardCap)
  }

  private func value<Element>(in values: [Element], at index: Int) -> Element? {
    if values.indices.contains(index) { return values[index] }
    return values.last
  }

  private func parseDate(_ value: String?) -> Date? {
    guard let value else { return nil }
    let precise = ISO8601DateFormatter()
    precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return precise.date(from: value) ?? ISO8601DateFormatter().date(from: value)
  }

  // MARK: - From the iPhone

  private func applyContext(_ applicationContext: [String: Any]) {
    let type = applicationContext["type"] as? String
    guard type == "duna.visionContext" || type == "duna.matchContext" else {
      return
    }
    let incomingSessionID = applicationContext["sessionId"] as? String
    let isNewSession = incomingSessionID != nil && incomingSessionID != sessionID
    if isNewSession {
      pointHistory = []
      highlightCount = 0
      sets = [WatchSetScore()]
      server = nil
      awaitingServer = true
      lastServer = [:]
      openingSide = [:]
      lastRallyEventID = nil
      lastRallyElapsedSeconds = nil
      lastRallyServer = nil
      lastRallyLabel = "No rally yet"
      videoID = nil
      matchID = nil
      latestLocalScoreAt = nil
    }
    if type == "duna.matchContext" {
      sessionID = nil
      videoID = nil
      sessionStatus = "setup"
      captureMode = "record"
      recordingStartedAt = nil
    } else {
      sessionID = incomingSessionID ?? sessionID
      videoID = applicationContext["videoId"] as? String ?? videoID
    }
    matchID = applicationContext["matchId"] as? String ?? matchID
    teamA = applicationContext["teamA"] as? String ?? teamA
    teamB = applicationContext["teamB"] as? String ?? teamB
    playersA = applicationContext["playersA"] as? [String] ?? playersA
    playersB = applicationContext["playersB"] as? [String] ?? playersB
    officialScoring = applicationContext["officialScoring"] as? Bool ?? officialScoring
    scoreOverlay = (applicationContext["scoreOverlay"] as? Bool ?? scoreOverlay) && !officialScoring
    sessionStatus = applicationContext["status"] as? String ?? sessionStatus
    if sessionStatus == "ended", let endedSessionID = sessionID {
      pendingPayloads.removeAll {
        $0["sessionId"] as? String == endedSessionID
      }
      updatePendingCount()
    }
    captureMode = applicationContext["captureMode"] as? String ?? captureMode
    if let startedAt = applicationContext["recordingStartedAt"] as? String {
      recordingStartedAt = parseDate(startedAt)
    }
    let incomingScoreAt = parseDate(
      applicationContext["scoreUpdatedAt"] as? String
    )
    let shouldApplyIncomingScore: Bool
    if isNewSession || latestLocalScoreAt == nil {
      shouldApplyIncomingScore = true
    } else if let incomingScoreAt, let latestLocalScoreAt {
      shouldApplyIncomingScore = incomingScoreAt >= latestLocalScoreAt
    } else {
      shouldApplyIncomingScore = false
    }
    if shouldApplyIncomingScore,
      let score = applicationContext["score"] as? [String: Any],
      let rows = score["sets"] as? [[String: Any]]
    {
      let next = rows.compactMap { row -> WatchSetScore? in
        guard let a = row["a"] as? Int, let b = row["b"] as? Int else {
          return nil
        }
        return WatchSetScore(a: a, b: b)
      }
      if !next.isEmpty && next != sets {
        sets = next
        // The phone's score wins; its serving side wins too. Keep the
        // player if the side matches, else that side's next player.
        if let side = score["serving"] as? String, side == "A" || side == "B" {
          if server?.side != side {
            server = Self.nextServer(after: side, current: server, lastServer: lastServer)
          }
          awaitingServer = false
        }
      }
      latestLocalScoreAt = incomingScoreAt ?? latestLocalScoreAt
    }
    if let format = applicationContext["format"] as? [String: Any] {
      setsToWin = format["setsToWin"] as? Int ?? setsToWin
      maximumSets = format["maximumSets"] as? Int ?? maximumSets
      pointTargets = format["pointTargets"] as? [Int] ?? pointTargets
      winBy = format["winBy"] as? Int ?? winBy
      sideSwitchIntervals =
        format["sideSwitchIntervals"] as? [Int] ?? sideSwitchIntervals
      hardCaps = format["hardCaps"] as? [Int] ?? hardCaps
    }
    if !liveFrames, let data = applicationContext["previewJPEG"] as? Data {
      previewImage = UIImage(data: data)
    }
    if !liveFrames, let capturedAt = applicationContext["previewCapturedAt"] as? String {
      previewCapturedAt = parseDate(capturedAt)
    }
    if let guidance = applicationContext["guidance"] as? [String: Any] {
      previewScore = guidance["qualityScore"] as? Int ?? previewScore
      previewAcceptable = guidance["acceptable"] as? Bool ?? false
      previewPartial = guidance["partialCourt"] as? Bool ?? false
      if let warnings = guidance["warnings"] as? [String], let first = warnings.first {
        previewQuality = first
      } else if previewPartial {
        previewQuality = "Partial court calibrated"
      } else {
        previewQuality = previewAcceptable ? "Court is in frame" : "Adjust camera"
      }
    }
    if let status = applicationContext["captureStatus"] as? [String: Any] {
      applyCaptureStatus(status)
    }
  }

  private func applyCaptureStatus(_ status: [String: Any]) {
    let wasCritical = captureDeviceBatteryCritical
    let previousState = captureHealthState
    captureHealthState = status["state"] as? String ?? captureHealthState
    cameraActive = status["cameraActive"] as? Bool ?? cameraActive
    captureDeviceBatteryPercent =
      status["batteryPercent"] as? Int ?? captureDeviceBatteryPercent
    captureDeviceCharging =
      status["batteryCharging"] as? Bool ?? captureDeviceCharging
    captureAlertMessage = status["message"] as? String
    if captureDeviceBatteryCritical && !wasCritical {
      WKInterfaceDevice.current().play(.notification)
    } else if captureHealthState != previousState &&
      (captureHealthState == "interrupted" ||
        captureHealthState == "failed" ||
        captureHealthState == "obscured")
    {
      WKInterfaceDevice.current().play(.failure)
    }
  }

  /// A one-off command (camera, overlay). Commands that only make sense now
  /// (zoom, live view) are dropped when the phone is away; a setting is
  /// queued so it lands when the phone is back.
  private func sendEphemeral(_ payload: [String: Any], queueIfAway: Bool) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated else { return }
    if session.isReachable {
      session.sendMessage(payload, replyHandler: nil) { _ in
        if queueIfAway { session.transferUserInfo(payload) }
      }
    } else if queueIfAway {
      session.transferUserInfo(payload)
    }
  }

  private func reachabilityChanged(_ reachable: Bool) {
    phoneReachable = reachable
    guard reachable else { return }
    flushPendingPayloads()
    if draftRevision > draftAckedRevision {
      draftRevision -= 1
      syncDraft()
    }
  }

  // MARK: - WCSessionDelegate

  nonisolated func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    let reachable = session.isReachable
    Task { @MainActor [weak self] in
      self?.phoneReachable = reachable
      guard activationState == .activated, error == nil else { return }
      self?.flushPendingPayloads()
    }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    let reachable = session.isReachable
    Task { @MainActor [weak self] in
      self?.reachabilityChanged(reachable)
    }
  }

  nonisolated func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any]
  ) {
    Task { @MainActor [weak self] in
      if message["type"] as? String == "duna.captureStatus" {
        self?.applyCaptureStatus(message)
      } else {
        self?.applyReceipt(message)
      }
    }
  }

  /// A live camera frame from the phone while the camera view is open.
  nonisolated func session(_ session: WCSession, didReceiveMessageData messageData: Data) {
    Task { @MainActor [weak self] in
      guard let self, let image = UIImage(data: messageData) else { return }
      self.previewImage = image
      self.previewCapturedAt = Date()
      self.liveFrames = true
    }
  }

  nonisolated func session(
    _ session: WCSession,
    didReceiveUserInfo userInfo: [String: Any] = [:]
  ) {
    Task { @MainActor [weak self] in
      if userInfo["type"] as? String == "duna.captureStatus" {
        self?.applyCaptureStatus(userInfo)
      } else {
        self?.applyReceipt(userInfo)
      }
    }
  }

  nonisolated func session(
    _ session: WCSession,
    didReceiveApplicationContext applicationContext: [String: Any]
  ) {
    Task { @MainActor [weak self] in
      self?.applyContext(applicationContext)
    }
  }
}
