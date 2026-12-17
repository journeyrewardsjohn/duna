import ExpoModulesCore
import Foundation
import WatchConnectivity

private let scoreDraftDefaultsKey = "duna.pendingWatchScoreDraft"
private let visionEventsDefaultsKey = "duna.pendingWatchVisionEvents"
private let seenVisionEventIDsDefaultsKey = "duna.seenWatchVisionEventIDs.v1"
private let cameraPreviewNotification = Notification.Name(
  "co.duna.watch.camera-preview"
)
private let captureStatusNotification = Notification.Name(
  "co.duna.watch.capture-status"
)
/// Posted for the camera when the Watch asks to zoom (`userInfo["step"]`:
/// -1 out, 0 back to 1x, 1 in). Both capture pipelines observe it.
private let cameraZoomNotification = Notification.Name(
  "co.duna.watch.camera-zoom"
)
/// While this time (seconds since 1970) is in the future the Watch has its
/// camera view open, so the capture pipelines send preview frames several
/// times a second instead of every two seconds. Read by both pipelines.
private let livePreviewUntilDefaultsKey = "duna.watch.livePreviewUntil"
private let scoreOverlayDefaultsKey = "duna.watch.scoreOverlay"
private let newestDraftDefaultsKey = "duna.watch.newestDraft"

private final class DunaWatchConnectivityCenter: NSObject, WCSessionDelegate {
  static let shared = DunaWatchConnectivityCenter()

  var onScoreDraft: ((String) -> Void)?
  var onVisionEvent: ((String) -> Void)?
  var onWatchPreference: ((String) -> Void)?

  private var currentContext: [String: Any] = [:]
  private var lastContextPreviewAt = Date.distantPast
  private var liveFrameInFlight = false
  private let visionStorageQueue = DispatchQueue(
    label: "co.duna.watch.vision-event-storage"
  )

  private override init() {
    super.init()
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(receiveCameraPreview(_:)),
      name: cameraPreviewNotification,
      object: nil
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(receiveCaptureStatus(_:)),
      name: captureStatusNotification,
      object: nil
    )
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    session.delegate = self
    session.activate()
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  func syncContext(json: String, type: String) -> Bool {
    guard
      WCSession.isSupported(),
      let data = json.data(using: .utf8),
      let payload = try? JSONSerialization.jsonObject(with: data)
        as? [String: Any]
    else {
      return false
    }
    let incomingSessionID = payload["sessionId"] as? String
    let currentSessionID = currentContext["sessionId"] as? String
    if type == "duna.matchContext"
      || (incomingSessionID != nil && incomingSessionID != currentSessionID)
    {
      currentContext = payload
    } else {
      currentContext.merge(payload) { _, next in next }
    }
    currentContext["type"] = type
    return publishContext()
  }

  /// The newest revision seen of the latest draft, kept after the draft is
  /// reviewed or discarded so a late copy never brings it back.
  private func isOlderRevision(_ payload: [String: Any]) -> Bool {
    guard
      let draftID = payload["draftId"] as? String,
      let revision = payload["revision"] as? Int
    else { return false }
    let seen = UserDefaults.standard.dictionary(forKey: newestDraftDefaultsKey)
    if seen?["draftId"] as? String == draftID,
      let newest = seen?["revision"] as? Int,
      revision <= newest
    {
      return true
    }
    UserDefaults.standard.set(
      ["draftId": draftID, "revision": revision],
      forKey: newestDraftDefaultsKey
    )
    return false
  }

  func pendingDraft() -> String? {
    UserDefaults.standard.string(forKey: scoreDraftDefaultsKey)
  }

  func clearPendingDraft() {
    UserDefaults.standard.removeObject(forKey: scoreDraftDefaultsKey)
  }

  func pendingVisionEvents() -> String? {
    visionStorageQueue.sync {
      UserDefaults.standard.string(forKey: visionEventsDefaultsKey)
    }
  }

  func acknowledgeVisionEvents(eventIdsJson: String) {
    guard
      let idData = eventIdsJson.data(using: .utf8),
      let ids = try? JSONSerialization.jsonObject(with: idData) as? [String]
    else {
      return
    }
    visionStorageQueue.sync {
      let acknowledged = Set(ids)
      let remaining = storedVisionEvents().filter { payload in
        guard let eventID = payload["eventId"] as? String else { return false }
        return !acknowledged.contains(eventID)
      }
      storeVisionEvents(remaining)
    }
  }

  private func publishContext() -> Bool {
    do {
      try WCSession.default.updateApplicationContext(currentContext)
      return true
    } catch {
      return false
    }
  }

  @objc
  private func receiveCameraPreview(_ notification: Notification) {
    guard
      let jpeg = notification.userInfo?["jpeg"] as? Data,
      jpeg.count <= 220_000
    else {
      return
    }
    let guidance = notification.userInfo?["guidance"] as? [String: Any]
    if isLivePreviewRequested {
      streamLiveFrame(jpeg, guidance: guidance)
    }
    // The application context is the Watch's fallback copy; it keeps the
    // two-second cadence so a live view never floods it.
    guard Date().timeIntervalSince(lastContextPreviewAt) >= 2 else { return }
    lastContextPreviewAt = Date()
    currentContext["previewJPEG"] = jpeg
    currentContext["previewCapturedAt"] =
      notification.userInfo?["capturedAt"] as? String
    if let guidance {
      currentContext["guidance"] = guidance
    }
    _ = publishContext()
  }

  private var isLivePreviewRequested: Bool {
    UserDefaults.standard.double(forKey: livePreviewUntilDefaultsKey)
      > Date().timeIntervalSince1970
  }

  /// One frame of the live camera view, straight to the Watch while it is in
  /// range. A frame still in flight means the link is busy: this one is
  /// dropped rather than queued, so the view stays current.
  private func streamLiveFrame(_ jpeg: Data, guidance: [String: Any]?) {
    guard
      WCSession.isSupported(),
      WCSession.default.activationState == .activated,
      WCSession.default.isReachable,
      !liveFrameInFlight
    else { return }
    liveFrameInFlight = true
    WCSession.default.sendMessageData(jpeg) { [weak self] _ in
      DispatchQueue.main.async { self?.liveFrameInFlight = false }
    } errorHandler: { [weak self] _ in
      DispatchQueue.main.async { self?.liveFrameInFlight = false }
    }
    if let guidance, let score = guidance["qualityScore"] as? Int {
      // Keep the quality score beside the live frames current too.
      if (currentContext["guidance"] as? [String: Any])?["qualityScore"] as? Int != score {
        currentContext["guidance"] = guidance
        _ = publishContext()
      }
    }
  }

  private func receiveCameraCommand(_ payload: [String: Any]) {
    if let live = payload["livePreview"] as? Bool {
      // The Watch renews this every few seconds while its camera view is
      // open, so a Watch that walks out of range stops the fast frames.
      let until = live ? Date().timeIntervalSince1970 + 8 : 0
      UserDefaults.standard.set(until, forKey: livePreviewUntilDefaultsKey)
    }
    if let step = payload["zoomStep"] as? Int {
      NotificationCenter.default.post(
        name: cameraZoomNotification,
        object: nil,
        userInfo: ["step": max(-1, min(1, step))]
      )
    }
  }

  private func receivePreference(_ payload: [String: Any]) -> Bool {
    guard
      let scoreOverlay = payload["scoreOverlay"] as? Bool,
      let data = try? JSONSerialization.data(
        withJSONObject: ["scoreOverlay": scoreOverlay]
      ),
      let json = String(data: data, encoding: .utf8)
    else { return false }
    UserDefaults.standard.set(scoreOverlay, forKey: scoreOverlayDefaultsKey)
    DispatchQueue.main.async { [weak self] in
      self?.onWatchPreference?(json)
    }
    return true
  }

  @objc
  private func receiveCaptureStatus(_ notification: Notification) {
    guard var status = notification.userInfo as? [String: Any] else { return }
    status["type"] = "duna.captureStatus"
    currentContext["captureStatus"] = status
    _ = publishContext()
    let session = WCSession.default
    guard session.activationState == .activated else { return }
    if session.isReachable {
      session.sendMessage(status, replyHandler: nil) { _ in
        session.transferUserInfo(status)
      }
    } else {
      session.transferUserInfo(status)
    }
  }

  private func receipt(
    for payload: [String: Any],
    accepted: Bool,
    message: String? = nil
  ) -> [String: Any] {
    var receipt: [String: Any] = [
      "type": "duna.watchReceipt",
      "accepted": accepted,
      "receivedAt": ISO8601DateFormatter().string(from: Date()),
    ]
    for key in ["eventId", "draftId"] {
      if let value = payload[key] as? String {
        receipt[key] = value
      }
    }
    if let message {
      receipt["message"] = message
    }
    return receipt
  }

  private func receive(_ payload: [String: Any]) -> [String: Any] {
    guard JSONSerialization.isValidJSONObject(payload) else {
      return receipt(
        for: payload,
        accepted: false,
        message: "iPhone received an invalid action"
      )
    }
    if payload["type"] as? String == "duna.cameraCommand" {
      receiveCameraCommand(payload)
      return receipt(for: payload, accepted: true)
    }
    if payload["type"] as? String == "duna.watchPreference" {
      return receipt(for: payload, accepted: receivePreference(payload))
    }
    if payload["type"] as? String == "duna.scoreDraft" {
      guard
        let data = try? JSONSerialization.data(withJSONObject: payload),
        let json = String(data: data, encoding: .utf8)
      else {
        return receipt(
          for: payload,
          accepted: false,
          message: "iPhone could not save the score"
        )
      }
      // The Watch sends each revision of a draft two ways (its application
      // context and an immediate message) and the two are not ordered, so
      // an older revision can land after a newer one. Keep the newest
      // (F35 in docs/state-machines/FINDINGS.md).
      if isOlderRevision(payload) {
        return receipt(for: payload, accepted: true, message: "iPhone has a newer score")
      }
      UserDefaults.standard.set(json, forKey: scoreDraftDefaultsKey)
      DispatchQueue.main.async { [weak self] in
        self?.onScoreDraft?(json)
      }
      return receipt(for: payload, accepted: true)
    }

    guard payload["type"] as? String == "duna.visionEvent" else {
      return receipt(
        for: payload,
        accepted: false,
        message: "iPhone does not recognize this action"
      )
    }
    if currentContext["status"] as? String == "ended",
      payload["sessionId"] as? String == currentContext["sessionId"] as? String
    {
      return receipt(
        for: payload,
        accepted: false,
        message: "This Duna Vision session has ended"
      )
    }
    guard
      let eventID = payload["eventId"] as? String,
      !eventID.isEmpty,
      let data = try? JSONSerialization.data(withJSONObject: payload),
      let json = String(data: data, encoding: .utf8)
    else {
      return receipt(
        for: payload,
        accepted: false,
        message: "iPhone could not save the match action"
      )
    }
    let isFirstDelivery = visionStorageQueue.sync {
      var seenEventIDs =
        UserDefaults.standard.stringArray(
          forKey: seenVisionEventIDsDefaultsKey
        ) ?? []
      var events = storedVisionEvents()
      if seenEventIDs.contains(eventID) || events.contains(where: {
        $0["eventId"] as? String == eventID
      }) {
        return false
      }
      // Record the id independently from the pending queue. A Watch action can
      // arrive through both the immediate message and background fallback; an
      // acknowledgement removes pending work but must never make that action
      // eligible to run a second time.
      events.append(payload)
      storeVisionEvents(Array(events.suffix(500)))
      seenEventIDs.append(eventID)
      UserDefaults.standard.set(
        Array(seenEventIDs.suffix(2_000)),
        forKey: seenVisionEventIDsDefaultsKey
      )
      return true
    }
    guard isFirstDelivery else {
      return receipt(
        for: payload,
        accepted: true,
        message: "iPhone already received this action"
      )
    }
    DispatchQueue.main.async { [weak self] in
      self?.onVisionEvent?(json)
    }
    return receipt(for: payload, accepted: true)
  }

  private func sendReceipt(_ receipt: [String: Any], through session: WCSession) {
    guard session.activationState == .activated else { return }
    if session.isReachable {
      session.sendMessage(receipt, replyHandler: nil) { _ in
        guard session.activationState == .activated else { return }
        session.transferUserInfo(receipt)
      }
    } else {
      session.transferUserInfo(receipt)
    }
  }

  private func storedVisionEvents() -> [[String: Any]] {
    guard
      let json = UserDefaults.standard.string(forKey: visionEventsDefaultsKey),
      let data = json.data(using: .utf8),
      let events = try? JSONSerialization.jsonObject(with: data)
        as? [[String: Any]]
    else {
      return []
    }
    return events
  }

  private func storeVisionEvents(_ events: [[String: Any]]) {
    guard
      JSONSerialization.isValidJSONObject(events),
      let data = try? JSONSerialization.data(withJSONObject: events),
      let json = String(data: data, encoding: .utf8)
    else {
      return
    }
    UserDefaults.standard.set(json, forKey: visionEventsDefaultsKey)
  }

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {}

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any]
  ) {
    sendReceipt(receive(message), through: session)
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    replyHandler(receive(message))
  }

  func session(
    _ session: WCSession,
    didReceiveUserInfo userInfo: [String: Any] = [:]
  ) {
    sendReceipt(receive(userInfo), through: session)
  }

  /// The Watch keeps its latest score in its application context, so a
  /// score kept out of range arrives on its own once the phone is back.
  func session(
    _ session: WCSession,
    didReceiveApplicationContext applicationContext: [String: Any]
  ) {
    guard applicationContext["type"] as? String == "duna.scoreDraft" else {
      return
    }
    sendReceipt(receive(applicationContext), through: session)
  }
}

public final class DunaWatchScoringModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DunaWatchScoring")

    Events("onScoreDraft", "onVisionEvent", "onWatchPreference")

    OnCreate {
      _ = DunaWatchConnectivityCenter.shared
      DunaWatchConnectivityCenter.shared.onScoreDraft = { [weak self] json in
        self?.sendEvent("onScoreDraft", ["json": json])
      }
      DunaWatchConnectivityCenter.shared.onVisionEvent = { [weak self] json in
        self?.sendEvent("onVisionEvent", ["json": json])
      }
      DunaWatchConnectivityCenter.shared.onWatchPreference = { [weak self] json in
        self?.sendEvent("onWatchPreference", ["json": json])
      }
    }

    OnDestroy {
      DunaWatchConnectivityCenter.shared.onScoreDraft = nil
      DunaWatchConnectivityCenter.shared.onVisionEvent = nil
      DunaWatchConnectivityCenter.shared.onWatchPreference = nil
    }

    Function("isSupported") {
      WCSession.isSupported()
    }

    Function("syncMatch") { (json: String) -> Bool in
      DunaWatchConnectivityCenter.shared.syncContext(
        json: json,
        type: "duna.matchContext"
      )
    }

    Function("syncVisionSession") { (json: String) -> Bool in
      DunaWatchConnectivityCenter.shared.syncContext(
        json: json,
        type: "duna.visionContext"
      )
    }

    Function("getPendingScoreDraft") { () -> String? in
      DunaWatchConnectivityCenter.shared.pendingDraft()
    }

    Function("clearPendingScoreDraft") {
      DunaWatchConnectivityCenter.shared.clearPendingDraft()
    }

    Function("getPendingVisionEvents") { () -> String? in
      DunaWatchConnectivityCenter.shared.pendingVisionEvents()
    }

    Function("acknowledgeVisionEvents") { (eventIdsJson: String) in
      DunaWatchConnectivityCenter.shared.acknowledgeVisionEvents(
        eventIdsJson: eventIdsJson
      )
    }
  }
}
