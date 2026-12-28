package com.margelo.nitro.nitroscreenrecorder

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import com.margelo.nitro.nitroscreenrecorder.utils.RecorderUtils
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

enum class ServiceState {
  IDLE,
  PREPARED,
  RECORDING
}

class ScreenRecordingService : Service() {

  private var mediaProjection: MediaProjection? = null
  private var mediaRecorder: MediaRecorder? = null
  private var virtualDisplay: VirtualDisplay? = null
  private var isRecording = false
  private var currentRecordingFile: File? = null
  private var enableMic = false

  private var screenWidth = 0
  private var screenHeight = 0
  private var screenDensity = 0
  private var startId: Int = -1
  private var state = ServiceState.IDLE

  private val binder = LocalBinder()

  private val mediaProjectionCallback = object : MediaProjection.Callback() {
    override fun onStop() {
      Log.d(TAG, "📱 MediaProjection stopped by system")
      if (isRecording) {
        stopRecording()
      } else if (state == ServiceState.PREPARED) {
        releaseProjection()
      }
    }
  }

  companion object {
    private const val TAG = "ScreenRecordingService"
    private const val NOTIFICATION_ID = 1001
    private const val CHANNEL_ID = "screen_recording_channel"
    @Volatile
    private var sessionStateSnapshot: ServiceState = ServiceState.IDLE
    private val sessionStateListeners = CopyOnWriteArrayList<(ServiceState) -> Unit>()

    const val ACTION_PREPARE = "PREPARE"
    const val ACTION_START_RECORDING = "START_RECORDING"
    const val ACTION_STOP_RECORDING = "STOP_RECORDING"
    const val ACTION_RELEASE = "RELEASE"
    const val EXTRA_RESULT_CODE = "RESULT_CODE"
    const val EXTRA_RESULT_DATA = "RESULT_DATA"
    const val EXTRA_ENABLE_MIC = "ENABLE_MIC"
    const val EXTRA_USE_PREPARED_CONSENT = "USE_PREPARED_CONSENT"

    fun getSessionStateSnapshot(): ServiceState = sessionStateSnapshot

    fun addSessionStateListener(listener: (ServiceState) -> Unit): () -> Unit {
      sessionStateListeners.add(listener)
      return {
        sessionStateListeners.remove(listener)
      }
    }
  }

  inner class LocalBinder : Binder() {
    fun getService(): ScreenRecordingService = this@ScreenRecordingService
  }

  private fun refreshScreenMetrics() {
    val metrics = RecorderUtils.initializeScreenMetrics(this)
    // Round down to even dimensions required by H.264 hardware encoders
    screenWidth = maxOf((metrics.width / 2) * 2, 2)
    screenHeight = maxOf((metrics.height / 2) * 2, 2)
    screenDensity = metrics.density
  }

  private fun getResultDataExtra(intent: Intent): Intent? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(EXTRA_RESULT_DATA)
    }
  }

  private fun startForegroundWithTypes(forRecording: Boolean, withMicrophone: Boolean) {
    val notification = createForegroundNotification(forRecording)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && withMicrophone) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      )
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  override fun onCreate() {
    super.onCreate()
    Log.d(TAG, "🚀 ScreenRecordingService onCreate called")
    RecorderUtils.createNotificationChannel(
      this,
      CHANNEL_ID,
      "Screen Recording",
      "Screen recording notification"
    )
    refreshScreenMetrics()
    updateState(ServiceState.IDLE)
    Log.d(TAG, "✅ ScreenRecordingService created successfully")
  }

  private fun updateState(newState: ServiceState) {
    state = newState
    sessionStateSnapshot = newState
    sessionStateListeners.forEach { listener ->
      listener(newState)
    }
    Log.d(TAG, "🧭 Session state updated to $newState")
  }

  override fun onBind(intent: Intent?): IBinder {
    Log.d(TAG, "🔗 onBind called")
    return binder
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    Log.d(TAG, "🚀 onStartCommand called with action: ${intent?.action}")

    this.startId = startId

    when (intent?.action) {
      ACTION_PREPARE -> {
        val resultCode =
          intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
        val resultData = getResultDataExtra(intent)

        Log.d(TAG, "🔑 Prepare projection: resultCode=$resultCode")

        if (resultData != null) {
          prepareProjection(resultCode, resultData)
        } else {
          Log.e(TAG, "❌ ResultData is null, cannot prepare projection")
        }
      }
      ACTION_START_RECORDING -> {
        val enableMicrophone = intent.getBooleanExtra(EXTRA_ENABLE_MIC, false)
        val usePreparedConsent =
          intent.getBooleanExtra(EXTRA_USE_PREPARED_CONSENT, false)

        if (usePreparedConsent && state == ServiceState.PREPARED) {
          Log.d(TAG, "🎬 Start recording from prepared state, enableMic=$enableMicrophone")
          startRecordingFromPrepared(enableMicrophone)
        } else {
          val resultCode =
            intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
          val resultData = getResultDataExtra(intent)

          Log.d(
            TAG,
            "🎬 Start recording: resultCode=$resultCode, enableMic=$enableMicrophone"
          )

          if (resultData != null) {
            if (state == ServiceState.PREPARED) {
              cleanupAll()
              updateState(ServiceState.IDLE)
            }
            startRecording(resultCode, resultData, enableMicrophone)
          } else {
            Log.e(TAG, "❌ ResultData is null, cannot start recording")
          }
        }
      }
      ACTION_STOP_RECORDING -> {
        Log.d(TAG, "🛑 Stop recording action received")
        stopRecording()
      }
      ACTION_RELEASE -> {
        Log.d(TAG, "🔓 Release action received")
        releaseProjection()
      }
    }

    return START_NOT_STICKY
  }

  private fun createForegroundNotification(forRecording: Boolean): Notification {
    val stopIntent = Intent(this, ScreenRecordingService::class.java).apply {
      action = ACTION_STOP_RECORDING
    }
    val stopPendingIntent = PendingIntent.getService(
      this,
      0,
      stopIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val releaseIntent = Intent(this, ScreenRecordingService::class.java).apply {
      action = ACTION_RELEASE
    }
    val releasePendingIntent = PendingIntent.getService(
      this,
      1,
      releaseIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(if (forRecording) "Recording screen..." else "Screen recording ready")
      .setContentText(
        if (forRecording) "Tap to stop recording" else "Ready to start recording"
      )
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .apply {
        if (forRecording) {
          addAction(android.R.drawable.ic_media_pause, "Stop", stopPendingIntent)
        } else {
          addAction(android.R.drawable.ic_delete, "Cancel", releasePendingIntent)
        }
      }
      .build()
  }

  private fun prepareProjection(resultCode: Int, resultData: Intent) {
    if (state != ServiceState.IDLE) {
      Log.w(TAG, "⚠️ Cannot prepare: state=$state")
      return
    }

    try {
      startForegroundWithTypes(forRecording = false, withMicrophone = false)

      val mediaProjectionManager =
        getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
      val projection =
        mediaProjectionManager.getMediaProjection(resultCode, resultData)
          ?: throw IllegalStateException("MediaProjection returned null")
      mediaProjection = projection
      projection.registerCallback(mediaProjectionCallback, null)

      updateState(ServiceState.PREPARED)
      Log.d(TAG, "✅ MediaProjection prepared")
    } catch (e: Exception) {
      Log.e(TAG, "❌ Error preparing projection: ${e.message}")
      e.printStackTrace()
      val error = RecordingError(
        name = "ProjectionPrepareError",
        message = e.message ?: "Failed to prepare projection"
      )
      NitroScreenRecorder.notifyGlobalRecordingError(error)
      cleanupAll()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(this.startId)
      updateState(ServiceState.IDLE)
    }
  }

  private fun startRecordingFromPrepared(enableMicrophone: Boolean) {
    if (state != ServiceState.PREPARED) {
      Log.w(TAG, "⚠️ Cannot start from prepared: state=$state")
      return
    }

    try {
      val projection = mediaProjection
        ?: throw IllegalStateException("Prepared MediaProjection is no longer available")
      this.enableMic = enableMicrophone
      refreshScreenMetrics()
      startForegroundWithTypes(forRecording = true, withMicrophone = enableMicrophone)

      val base = applicationContext.externalCacheDir
        ?: applicationContext.filesDir
      val recordingsDir = File(base, "recordings")
      currentRecordingFile =
        RecorderUtils.createOutputFile(recordingsDir, "global_recording")

      mediaRecorder = RecorderUtils.setupMediaRecorder(
        this,
        enableMicrophone,
        currentRecordingFile!!,
        screenWidth,
        screenHeight,
        8 * 1024 * 1024
      )
      mediaRecorder?.prepare()

      virtualDisplay = projection.createVirtualDisplay(
        "GlobalScreenRecording",
        screenWidth,
        screenHeight,
        screenDensity,
        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
        mediaRecorder?.surface,
        null,
        null
      )

      mediaRecorder?.start()
      isRecording = true
      updateState(ServiceState.RECORDING)

      val event = ScreenRecordingEvent(
        type = RecordingEventType.GLOBAL,
        reason = RecordingEventReason.BEGAN
      )
      NitroScreenRecorder.notifyGlobalRecordingEvent(event)

      Log.d(TAG, "🎉 Recording started from prepared state")
    } catch (e: Exception) {
      Log.e(TAG, "❌ Error starting recording from prepared: ${e.message}")
      e.printStackTrace()
      isRecording = false
      currentRecordingFile?.delete()
      cleanupAll()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(this.startId)
      updateState(ServiceState.IDLE)
      val error = RecordingError(
        name = "RecordingStartError",
        message = e.message ?: "Failed to start recording"
      )
      NitroScreenRecorder.notifyGlobalRecordingError(error)
    }
  }

  fun startRecording(
    resultCode: Int,
    resultData: Intent,
    enableMicrophone: Boolean
  ) {
    Log.d(
      TAG,
      "🎬 startRecording called: resultCode=$resultCode, enableMic=$enableMicrophone"
    )

    if (isRecording) {
      Log.w(TAG, "⚠️ Already recording")
      return
    }

    try {
      this.enableMic = enableMicrophone
      refreshScreenMetrics()

      startForegroundWithTypes(forRecording = true, withMicrophone = enableMicrophone)

      val mediaProjectionManager =
        getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
      val projection =
        mediaProjectionManager.getMediaProjection(resultCode, resultData)
          ?: throw IllegalStateException("MediaProjection returned null")
      mediaProjection = projection

      // Register the callback BEFORE creating VirtualDisplay
      projection.registerCallback(mediaProjectionCallback, null)

      // write into the app-specific external cache (no runtime READ_EXTERNAL_STORAGE needed)
      val base = applicationContext.externalCacheDir
        ?: applicationContext.filesDir
      val recordingsDir = File(base, "recordings")
      currentRecordingFile =
        RecorderUtils.createOutputFile(recordingsDir, "global_recording")

      mediaRecorder = RecorderUtils.setupMediaRecorder(
        this,
        enableMicrophone,
        currentRecordingFile!!,
        screenWidth,
        screenHeight,
        8 * 1024 * 1024
      ) // 8 Mbps
      mediaRecorder?.prepare()

      virtualDisplay = projection.createVirtualDisplay(
        "GlobalScreenRecording",
        screenWidth,
        screenHeight,
        screenDensity,
        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
        mediaRecorder?.surface,
        null,
        null
      )

      mediaRecorder?.start()
      isRecording = true
      updateState(ServiceState.RECORDING)

      val event = ScreenRecordingEvent(
        type = RecordingEventType.GLOBAL,
        reason = RecordingEventReason.BEGAN
      )
      NitroScreenRecorder.notifyGlobalRecordingEvent(event)

      Log.d(TAG, "🎉 Global screen recording started successfully")

    } catch (e: Exception) {
      Log.e(TAG, "❌ Error starting global recording: ${e.message}")
      e.printStackTrace()
      isRecording = false
      currentRecordingFile?.delete()
      val error = RecordingError(
        name = "RecordingStartError",
        message = e.message ?: "Failed to start recording"
      )
      NitroScreenRecorder.notifyGlobalRecordingError(error)
      cleanupAll()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(this.startId)
      updateState(ServiceState.IDLE)
    }
  }

  fun stopRecording(): File? {
    Log.d(TAG, "🛑 stopRecording called")

    if (!isRecording) {
      Log.w(TAG, "⚠️ Not recording")
      return null
    }

    var recordingFile: File? = null
    isRecording = false

    try {
      mediaRecorder?.stop()
      recordingFile = currentRecordingFile

      // Optimize MP4 for streaming (faststart)
      recordingFile?.let {
        recordingFile = RecorderUtils.optimizeForStreaming(it)
      }

      mediaRecorder?.release()
      mediaRecorder = null

      val event = ScreenRecordingEvent(
        type = RecordingEventType.GLOBAL,
        reason = RecordingEventReason.ENDED
      )
      recordingFile?.let {
        NitroScreenRecorder.notifyGlobalRecordingFinished(it, event, enableMic)
      }

      cleanupAll()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(this.startId)
      updateState(ServiceState.IDLE)

      Log.d(TAG, "🎉 Global screen recording stopped successfully")

    } catch (e: Exception) {
      Log.e(TAG, "❌ Error stopping global recording: ${e.message}")
      e.printStackTrace()
      currentRecordingFile?.delete()
      val error = RecordingError(
        name = "RecordingStopError",
        message = e.message ?: "Failed to stop recording"
      )
      NitroScreenRecorder.notifyGlobalRecordingError(error)
      cleanupAll()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf(this.startId)
      updateState(ServiceState.IDLE)
    }

    return recordingFile
  }

  private fun releaseProjection() {
    Log.d(TAG, "🔓 releaseProjection called")
    if (isRecording) {
      Log.w(TAG, "⚠️ Ignoring release while recording")
      return
    }
    cleanupAll()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf(this.startId)
    updateState(ServiceState.IDLE)
    Log.d(TAG, "✅ MediaProjection released")
  }

  private fun cleanupAll() {
    Log.d(TAG, "🧹 cleanupAll() called")

    try {
      virtualDisplay?.release()
    } catch (e: Exception) {
      Log.e(TAG, "❌ Error releasing VirtualDisplay: ${e.message}")
    } finally {
      virtualDisplay = null
    }

    try {
      mediaRecorder?.release()
    } catch (e: Exception) {
      Log.e(TAG, "❌ Error releasing MediaRecorder: ${e.message}")
    } finally {
      mediaRecorder = null
    }

    try {
      // Unregister callback before stopping MediaProjection
      mediaProjection?.unregisterCallback(mediaProjectionCallback)
      mediaProjection?.stop()
    } catch (e: Exception) {
      Log.e(TAG, "❌ Error stopping MediaProjection: ${e.message}")
    } finally {
      mediaProjection = null
      currentRecordingFile = null
    }

    Log.d(TAG, "✅ Cleanup completed")
  }

  fun isCurrentlyRecording(): Boolean = getSessionStateSnapshot() == ServiceState.RECORDING

  override fun onDestroy() {
    Log.d(TAG, "💀 onDestroy called")
    cleanupAll()
    updateState(ServiceState.IDLE)
    super.onDestroy()
  }
}
