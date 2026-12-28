import AVFoundation
import ReplayKit
import UserNotifications
import Darwin

@_silgen_name("finishBroadcastGracefully")
func finishBroadcastGracefully(_ handler: RPBroadcastSampleHandler)

/*
 Handles the main processing of the global broadcast.
 The app-group identifier is fetched from the extension's Info.plist
 ("BroadcastExtensionAppGroupIdentifier" key) so you don't have to hard-code it here.
 */
final class SampleHandler: RPBroadcastSampleHandler {

  // MARK: – Properties

  private func appGroupIDFromPlist() -> String? {
    guard let value = Bundle.main.object(forInfoDictionaryKey: "BroadcastExtensionAppGroupIdentifier") as? String,
      !value.isEmpty
    else {
      return nil
    }
    return value
  }
  
  // Store both the CFString and CFNotificationName versions
  private static let stopNotificationString = "com.nitroscreenrecorder.stopBroadcast" as CFString
  private static let stopNotificationName = CFNotificationName(stopNotificationString)

  private lazy var hostAppGroupIdentifier: String? = {
    return appGroupIDFromPlist()
  }()

  private var writer: BroadcastWriter?
  private let fileManager: FileManager = .default
  private let nodeURL: URL
  private let stateLock = NSLock()
  private var sawMicBuffers = false
  private var hasFinalized = false
  private var isObservingStopSignal = false

  // MARK: – Init
  override init() {
    nodeURL = fileManager.temporaryDirectory
      .appendingPathComponent(UUID().uuidString)
      .appendingPathExtension(for: .mpeg4Movie)

    fileManager.removeFileIfExists(url: nodeURL)
    super.init()
  }

  deinit {
    stopListeningForStopSignal()
  }

  private func startListeningForStopSignal() {
    stateLock.lock()
    if isObservingStopSignal {
      stateLock.unlock()
      return
    }
    isObservingStopSignal = true
    stateLock.unlock()

    let center = CFNotificationCenterGetDarwinNotifyCenter()

    CFNotificationCenterAddObserver(
      center,
      UnsafeMutableRawPointer(Unmanaged.passUnretained(self).toOpaque()),
      { _, observer, name, _, _ in
        guard
          let observer,
          let name,
          name == SampleHandler.stopNotificationName
        else { return }

        let me = Unmanaged<SampleHandler>
          .fromOpaque(observer)
          .takeUnretainedValue()
        me.stopBroadcastGracefully()
      },
      SampleHandler.stopNotificationString,
      nil,
      .deliverImmediately
    )
  }

  private func stopListeningForStopSignal() {
    stateLock.lock()
    let shouldRemove = isObservingStopSignal
    isObservingStopSignal = false
    stateLock.unlock()

    guard shouldRemove else { return }

    CFNotificationCenterRemoveObserver(
      CFNotificationCenterGetDarwinNotifyCenter(),
      UnsafeMutableRawPointer(Unmanaged.passUnretained(self).toOpaque()),
      SampleHandler.stopNotificationName,
      nil
    )
  }

  // MARK: – Broadcast lifecycle
  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    stateLock.lock()
    hasFinalized = false
    sawMicBuffers = false
    stateLock.unlock()

    startListeningForStopSignal()

    guard let groupID = hostAppGroupIdentifier else {
      finishBroadcastWithError(
        NSError(
          domain: "SampleHandler",
          code: 1,
          userInfo: [NSLocalizedDescriptionKey: "Missing app group identifier"]
        )
      )
      return
    }

    // Clean up old recordings
    cleanupOldRecordings(in: groupID)

    // Start recording
    let screen: UIScreen = .main
    do {
      writer = try .init(
        outputURL: nodeURL,
        screenSize: screen.bounds.size,
        screenScale: screen.scale
      )
      try writer?.start()
    } catch {
      finishBroadcastWithError(error)
    }
  }

  private func cleanupOldRecordings(in groupID: String) {
    guard let docs = fileManager.containerURL(
      forSecurityApplicationGroupIdentifier: groupID)?
      .appendingPathComponent("Library/Documents/", isDirectory: true)
    else { return }

    do {
      let items = try fileManager.contentsOfDirectory(at: docs, includingPropertiesForKeys: nil)
      for url in items where url.pathExtension.lowercased() == "mp4" {
        try? fileManager.removeItem(at: url)
      }
    } catch {
      // Non-critical error, continue with broadcast
    }
  }

  override func processSampleBuffer(
    _ sampleBuffer: CMSampleBuffer,
    with sampleBufferType: RPSampleBufferType
  ) {
    guard let writer else { return }

    if sampleBufferType == .audioMic {
      stateLock.lock()
      sawMicBuffers = true
      stateLock.unlock()
    }

    do {
      _ = try writer.processSampleBuffer(sampleBuffer, with: sampleBufferType)
    } catch {
      finishBroadcastWithError(error)
    }
  }

  override func broadcastPaused() {
    writer?.pause()
  }

  override func broadcastResumed() {
    writer?.resume()
  }

  private func stopBroadcastGracefully() {
    // ReplayKit does not invoke `broadcastFinished()` when terminating via
    // `finishBroadcastWithError(nil)`, so finalize and persist the recording first.
    finalizeBroadcastIfNeeded()
    finishBroadcastGracefully(self)
  }

  override func broadcastFinished() {
    finalizeBroadcastIfNeeded()
  }

  private func finalizeBroadcastIfNeeded() {
    stateLock.lock()
    if hasFinalized {
      stateLock.unlock()
      return
    }
    hasFinalized = true
    let micWasUsed = sawMicBuffers
    stateLock.unlock()

    stopListeningForStopSignal()

    guard let writer else { return }
    self.writer = nil

    // Finish writing
    let outputURL: URL
    do {
      outputURL = try writer.finish()
    } catch {
      fileManager.removeFileIfExists(url: nodeURL)
      return
    }

    guard let groupID = hostAppGroupIdentifier else {
      fileManager.removeFileIfExists(url: outputURL)
      return
    }

    // Get container directory
    guard let containerURL = fileManager
      .containerURL(forSecurityApplicationGroupIdentifier: groupID)?
      .appendingPathComponent("Library/Documents/", isDirectory: true)
    else {
      fileManager.removeFileIfExists(url: outputURL)
      return
    }

    // Create directory if needed
    do {
      try fileManager.createDirectory(at: containerURL, withIntermediateDirectories: true)
    } catch {
      fileManager.removeFileIfExists(url: outputURL)
      return
    }

    // Move file to shared container
    let destination = containerURL.appendingPathComponent(outputURL.lastPathComponent)
    fileManager.removeFileIfExists(url: destination)
    do {
      try fileManager.moveItem(at: outputURL, to: destination)
    } catch {
      fileManager.removeFileIfExists(url: outputURL)
      return
    }

    // Persist microphone state
    UserDefaults(suiteName: groupID)?
      .set(micWasUsed, forKey: "LastBroadcastMicrophoneWasEnabled")
  }
}

// MARK: – Helpers
extension FileManager {
  fileprivate func removeFileIfExists(url: URL) {
    guard fileExists(atPath: url.path) else { return }
    try? removeItem(at: url)
  }
}