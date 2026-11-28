package com.example.livesub

import android.annotation.SuppressLint
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.media.*
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.view.*
import android.widget.TextView
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.*

class SubtitleOverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var overlayView: View
    private lateinit var tvOriginal: TextView
    private lateinit var tvTranslated: TextView
    private lateinit var subtitlePacer: SubtitleDisplayPacer

    private lateinit var audioManager: AudioManager
    private var mediaProjection: MediaProjection? = null
    private var audioRecord: AudioRecord? = null
    private var isCapturing = false

    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val mainScope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private lateinit var aiEngine: AsrTranslatorEngine

    // Lưu số lượng/trạng thái trình phát âm thanh để biết khi nào người dùng chuyển video
    private var lastActivePlayerCount = -1

    // Callback hệ thống: Tự động kích hoạt khi Chrome/YouTube dừng, phát mới hoặc chuyển video
    private val playbackCallback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        object : AudioManager.AudioPlaybackCallback() {
            override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>?) {
                super.onPlaybackConfigChanged(configs)
                val activeMediaPlayers = configs?.count {
                    it.audioAttributes.usage == AudioAttributes.USAGE_MEDIA
                } ?: 0

                // Khi luồng phát Media thay đổi trạng thái (Play/Pause)
                if (activeMediaPlayers != lastActivePlayerCount) {
                    val wasPlaying = lastActivePlayerCount > 0
                    val isPlaying = activeMediaPlayers > 0
                    lastActivePlayerCount = activeMediaPlayers

                    if (!isPlaying && wasPlaying) {
                        // Người dùng chỉ tạm dừng (Pause): chỉ xả đệm âm thanh thừa, giữ nguyên toàn bộ ngữ cảnh nhân vật & bộ nhớ dịch!
                        if (::aiEngine.isInitialized) {
                            aiEngine.flushAudioOnlyOnQuickSeek()
                        }
                    }
                }
            }
        }
    } else null

    override fun onCreate() {
        super.onCreate()
        Log.d("SubtitleOverlayService", "onCreate called")
        setupFloatingWindow()

        try {
            audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && playbackCallback != null) {
                audioManager.registerAudioPlaybackCallback(playbackCallback, Handler(Looper.getMainLooper()))
            }
        } catch (e: Exception) {
            Log.w("SubtitleOverlayService", "registerAudioPlaybackCallback failed: ${e.message}")
        }

        val savedGroqKey = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
            .getString("groq_api_keys", AsrTranslatorEngine.DEFAULT_GROQ_KEYS) ?: AsrTranslatorEngine.DEFAULT_GROQ_KEYS

        aiEngine = AsrTranslatorEngine(
            context = this,
            onResultCallback = { _, translated, isFinal, isSubordinateOrFemale ->
                mainScope.launch {
                    subtitlePacer.enqueueSubtitle(translated, isContinuation = !isFinal, isSubordinateOrFemale = isSubordinateOrFemale)
                }
            }
        ).apply {
            groqFreeApiKey = savedGroqKey
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d("SubtitleOverlayService", "onStartCommand called, startId=$startId")
        startForegroundNotification()

        val resultCode = intent?.getIntExtra("RESULT_CODE", Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val resultData = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra("RESULT_DATA", Intent::class.java)
        } else {
            intent?.getParcelableExtra("RESULT_DATA")
        }

        if (resultCode != Activity.RESULT_CANCELED && resultData != null) {
            val projectionManager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            try {
                mediaProjection = projectionManager.getMediaProjection(resultCode, resultData)
            } catch (e: Exception) {
                Log.w("SubtitleOverlayService", "getMediaProjection error: ${e.message}")
            }
        }

        aiEngine.initEngine {
            startInternalAudioCapture()
        }

        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startInternalAudioCapture() {
        val sampleRate = 16000
        val bufferSize = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ) * 2

        val audioFormat = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .build()

        try {
            audioRecord = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && mediaProjection != null) {
                val config = AudioPlaybackCaptureConfiguration.Builder(mediaProjection!!)
                    .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                    .addMatchingUsage(AudioAttributes.USAGE_GAME)
                    .build()

                AudioRecord.Builder()
                    .setAudioFormat(audioFormat)
                    .setBufferSizeInBytes(bufferSize)
                    .setAudioPlaybackCaptureConfig(config)
                    .build()
            } else {
                @Suppress("DEPRECATION")
                AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                )
            }

            if (audioRecord?.state == AudioRecord.STATE_INITIALIZED) {
                audioRecord?.startRecording()
                isCapturing = true
                Log.d("SubtitleOverlayService", "AudioRecord started successfully, capturing audio...")

                serviceScope.launch {
                    val shortBuffer = ShortArray(1600) // Gói 100ms ở 16kHz
                    while (isCapturing) {
                        val readCount = audioRecord?.read(shortBuffer, 0, shortBuffer.size) ?: 0
                        if (readCount > 0) {
                            val floatSamples = FloatArray(readCount) { i -> shortBuffer[i] / 32768.0f }
                            aiEngine.processAudioSamples(floatSamples)
                        }
                    }
                }
            } else {
                Log.e("SubtitleOverlayService", "AudioRecord failed to initialize! State: ${audioRecord?.state}")
            }
        } catch (e: Exception) {
            Log.e("SubtitleOverlayService", "startInternalAudioCapture error: ${e.message}", e)
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupFloatingWindow() {
        Log.d("SubtitleOverlayService", "setupFloatingWindow: initializing overlay")
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        overlayView = LayoutInflater.from(this).inflate(R.layout.layout_floating_sub, null)
        tvOriginal = overlayView.findViewById(R.id.tvOriginal)
        tvTranslated = overlayView.findViewById(R.id.tvTranslated)
        subtitlePacer = SubtitleDisplayPacer(tvOriginal, tvTranslated)

        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = 120
        }

        overlayView.setOnTouchListener(object : View.OnTouchListener {
            private var initialY = 0
            private var initialTouchY = 0f
            override fun onTouch(v: View, event: MotionEvent): Boolean {
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        initialY = params.y
                        initialTouchY = event.rawY
                        return true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        params.y = initialY + (event.rawY - initialTouchY).toInt()
                        windowManager.updateViewLayout(overlayView, params)
                        return true
                    }
                }
                return false
            }
        })

        try {
            windowManager.addView(overlayView, params)
            Log.d("SubtitleOverlayService", "setupFloatingWindow: overlayView added to windowManager successfully")
        } catch (e: Exception) {
            Log.e("SubtitleOverlayService", "setupFloatingWindow error: ${e.message}", e)
        }
    }

    private fun startForegroundNotification() {
        val channelId = "live_sub_channel"
        val channel = NotificationChannel(channelId, "Live Subtitle", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)

        val notification = Notification.Builder(this, channelId)
            .setContentTitle("Đang chạy phụ đề trực tiếp")
            .setContentText("Tự động nhận diện ngữ cảnh & chuyển cảnh video")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .build()

        val foregroundServiceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        } else {
            0
        }
        ServiceCompat.startForeground(this, 1, notification, foregroundServiceType)
        Log.d("SubtitleOverlayService", "startForegroundNotification completed")
    }

    override fun onDestroy() {
        Log.d("SubtitleOverlayService", "onDestroy called")
        isCapturing = false
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && playbackCallback != null) {
                audioManager.unregisterAudioPlaybackCallback(playbackCallback)
            }
        } catch (_: Exception) {}
        serviceScope.cancel()
        mainScope.cancel()
        if (::subtitlePacer.isInitialized) subtitlePacer.release()
        audioRecord?.stop()
        audioRecord?.release()
        mediaProjection?.stop()
        aiEngine.release()
        if (::overlayView.isInitialized) windowManager.removeView(overlayView)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
