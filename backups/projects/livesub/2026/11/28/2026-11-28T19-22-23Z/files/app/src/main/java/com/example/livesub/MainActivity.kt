package com.example.livesub

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.*
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import android.content.res.ColorStateList
import android.view.KeyEvent
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebSettingsCompat
import androidx.webkit.UserAgentMetadata
import kotlinx.coroutines.*

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var pendingUserGesturePopup: WebView? = null
    private lateinit var etUrl: EditText
    private lateinit var btnMenu: View
    private lateinit var btnClearUrl: View
    private lateinit var pageProgressBar: ProgressBar
    private lateinit var topToolbar: View
    private var isSilentMode: Boolean = false
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var subtitleOverlayBox: View
    private lateinit var tvOriginal: TextView
    private lateinit var tvTranslated: TextView

    private lateinit var seekGestureDetector: GestureDetector
    private lateinit var subtitlePacer: SubtitleDisplayPacer
    // Audio-only mode: retain the legacy translation engine source for rollback, but do not initialize it.
    private val realtimeTranslationEnabled = true
    private lateinit var aiEngine: AsrTranslatorEngine
    private lateinit var hlsBrowserReader: HlsBrowserSegmentReader
    private val mainScope = CoroutineScope(Dispatchers.Main + SupervisorJob())
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var isWebCssFullscreen = false
    private var lastLoadedVideoPageUrl: String = ""
    private lateinit var audioBridge: WebAudioTapBridge
    private val hlsNetwork = HlsNetworkObserver()
    private var hlsDocumentGeneration = 0L
    private var receiveEmbeddedHls: ((String) -> Unit)? = null
    private var receiveEmbeddedPlayback: ((String) -> Unit)? = null
    private var automaticHlsJob: Job? = null
    private var automaticHlsTarget: AutomaticHlsTarget? = null
    private val automaticHlsAttempts = mutableSetOf<String>()
    private val automaticHlsCues = mutableListOf<HlsSubtitleCue>()
    private val automaticHlsCueBuffer = HlsSubtitleCueAccumulator()
    private var automaticHlsVisibleText = ""
    private var lastHlsProbeState = ""
    private var lastPlayerDiagnosticsState = ""
    private var playerDiagnosticsPending = false
    private var lastSubtitlePlayer: HlsPlayback? = null
    private var subtitleVideoAnchored = false
    private var automaticHlsShownAtElapsedMs = 0L

    private data class HlsPlayback(
        val id: String,
        val src: String,
        val positionMs: Long,
        val playing: Boolean,
        val urls: List<String>,
        val playedDirectories: Set<String>,
        val bounds: android.graphics.RectF?,
        val aspect: Float?
    )
    private class AutomaticHlsTarget(val source: String, var player: HlsPlayback) {
        // Do not automatically switch/retry URLs after access denial. A user
        // navigation/reload explicitly starts a new authorized media session.
        var paused = false
    }

    private fun resetForPage(url: String?, force: Boolean = false) {
        val identity = MediaSessionGate.pageIdentity(url.orEmpty())
        if (!force && identity == lastLoadedVideoPageUrl) return
        lastLoadedVideoPageUrl = identity
        hlsNetwork.reset(url.orEmpty(), force)
        FilmTitlePronounResolver.resetForPage(url.orEmpty())
        resetAutomaticHls()
        if (::subtitleOverlayBox.isInitialized) restoreSubtitleOverlayDefaultPosition()
        if (::audioBridge.isInitialized) audioBridge.pageChanged()
        if (::aiEngine.isInitialized) aiEngine.resetSceneContext("Chuyển trang hoặc phim", clearPageMetadata = true)
    }
    private var hlsExportJob: kotlinx.coroutines.Job? = null
    private var exportEngine: Pair<AsrTranslatorEngine, CompletableDeferred<Boolean>>? = null
    private var pendingSubtitles: String? = null
    private var pendingOriginalSubtitles: String? = null
    private val originalSubtitleFileLauncher = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/x-subrip")
    ) { target ->
        val subtitles = pendingOriginalSubtitles
        if (target != null && subtitles != null) mainScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    contentResolver.openOutputStream(target, "w")?.bufferedWriter(Charsets.UTF_8)?.use {
                        it.write(subtitles)
                    } ?: error("Không mở được tệp đích")
                }
                Toast.makeText(this@MainActivity, "Đã lưu SRT gốc", Toast.LENGTH_SHORT).show()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                Toast.makeText(this@MainActivity, "Chưa lưu được SRT gốc", Toast.LENGTH_SHORT).show()
            }
        }
    }
    private val subtitleFileLauncher = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/x-subrip")
    ) { target ->
        val subtitles = pendingSubtitles
        if (target != null && subtitles != null) {
            mainScope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        contentResolver.openOutputStream(target, "w")?.bufferedWriter(Charsets.UTF_8)?.use {
                            it.write(subtitles)
                        } ?: error("Không mở được tệp đích")
                    }
                    if (pendingSubtitles === subtitles) pendingSubtitles = null
                    Toast.makeText(this@MainActivity, "Đã lưu phụ đề SRT", Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    Toast.makeText(this@MainActivity, "Chưa lưu được SRT. Có thể lưu lại từ Menu.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }
    private var pendingAudioFile: java.io.File? = null
    private val audioFileLauncher = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("audio/mp4")
    ) { target ->
        val source = pendingAudioFile
        if (target != null && source != null) {
            mainScope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        contentResolver.openOutputStream(target, "w")?.use { output ->
                            source.inputStream().use { it.copyTo(output) }
                        } ?: error("Không mở được tệp đích")
                    }
                    Toast.makeText(this@MainActivity, "Đã lưu âm thanh M4A", Toast.LENGTH_LONG).show()
                    pendingAudioFile = null
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    Toast.makeText(this@MainActivity, "Lưu thất bại; có thể thử lại: " + e.javaClass.simpleName, Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun setImmersiveFullscreen(enable: Boolean) {
        isWebCssFullscreen = enable
        val windowInsetsController = WindowCompat.getInsetsController(window, window.decorView)
        windowInsetsController.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE

        if (enable) {
            topToolbar.visibility = View.GONE
            if (::pageProgressBar.isInitialized) pageProgressBar.visibility = View.GONE
            windowInsetsController.hide(WindowInsetsCompat.Type.systemBars())
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_FULLSCREEN
            )
            subtitleOverlayBox.bringToFront()
        } else {
            if (customFullscreenView == null) {
                topToolbar.visibility = View.VISIBLE
                windowInsetsController.show(WindowInsetsCompat.Type.systemBars())
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(true)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#1E1E1E")
        window.navigationBarColor = Color.parseColor("#121212")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            window.decorView.systemUiVisibility = window.decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
        }
        setContentView(R.layout.activity_main)

        bindViews()
        if (realtimeTranslationEnabled) setupDraggableSubtitleBox()
        else {
            subtitleOverlayBox.visibility = View.GONE
            tvTranslated.maxLines = 2
            tvTranslated.ellipsize = android.text.TextUtils.TruncateAt.END
            tvTranslated.textSize = 18f
        }

        seekGestureDetector = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (topToolbar.visibility == View.VISIBLE && e.rawY <= topToolbar.height + 20) {
                    android.util.Log.d("LiveSubSeek", "double_tap_ignored reason=toolbar y=" + e.rawY)
                    return false
                }

                // Use the actual player surface bounds, not the device-wide width.
                // This remains correct in landscape, CSS fullscreen and native fullscreen.
                val gestureTarget = customFullscreenView ?: webView
                val location = IntArray(2)
                gestureTarget.getLocationOnScreen(location)
                val localX = e.rawX - location[0]
                val targetWidth = gestureTarget.width.takeIf { it > 0 }
                    ?: resources.displayMetrics.widthPixels
                val leftBoundary = targetWidth * 0.40f
                val rightBoundary = targetWidth * 0.60f

                android.util.Log.i(
                    "LiveSubSeek",
                    "native_double_tap rawX=" + e.rawX +
                        " localX=" + localX +
                        " width=" + targetWidth +
                        " target=" + if (localX < leftBoundary) "backward" else if (localX > rightBoundary) "forward" else "center"
                )
                when {
                    localX < leftBoundary -> {
                        triggerVideoSeek(-5)
                        return true
                    }
                    localX > rightBoundary -> {
                        triggerVideoSeek(5)
                        return true
                    }
                }
                return false
            }
        })

        subtitlePacer = SubtitleDisplayPacer(
            tvPreviousLine = tvOriginal,
            tvCurrentLine = tvTranslated
        )

        if (realtimeTranslationEnabled) {
        aiEngine = AsrTranslatorEngine(
            context = this,
            onResultCallback = { _, translated, isFinal, isSubordinateOrFemale ->
                // Khi isFinal == false nghĩa là câu đang được nối dài thêm vế mới (isContinuation = true)
                subtitlePacer.enqueueSubtitle(translated, isContinuation = !isFinal, isSubordinateOrFemale = isSubordinateOrFemale)
            },
            onSceneResetCallback = { _ ->
                subtitlePacer.advanceSession(aiEngine.currentSessionId())
            },
            onTimedResultCallback = { event ->
                subtitlePacer.enqueueTimedSubtitle(event)
            },
            onStatusCallback = { statusMsg ->
                if (statusMsg.startsWith("⚠️")) {
                    mainScope.launch {
                        Toast.makeText(this@MainActivity, statusMsg, Toast.LENGTH_LONG).show()
                    }
                }
            }
        )

        val prefs = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
        aiEngine.groqFreeApiKey = prefs.getString("groq_api_keys", AsrTranslatorEngine.DEFAULT_GROQ_KEYS) ?: ""
        aiEngine.geminiApiKeys = prefs.getString("gemini_api_keys", "") ?: ""
        aiEngine.cloudflareAccountId = prefs.getString("cloudflare_account_id", "") ?: ""
        aiEngine.cloudflareApiToken = prefs.getString("cloudflare_api_token", "") ?: ""

        }
        setupSilentWebView()
        startAutomaticHlsObservation()
        val intentUrl = intent?.dataString
        if (intentUrl == "livesub://fullscreen") {
            loadHomeWelcomePage()
            setImmersiveFullscreen(true)
        } else if (intentUrl == "livesub://exit_fullscreen") {
            loadHomeWelcomePage()
            setImmersiveFullscreen(false)
        } else {
            val initialInput = if (!intentUrl.isNullOrEmpty()) intentUrl else etUrl.text.toString().trim()
            if (initialInput.isNotEmpty()) {
                loadWebUrl(initialInput)
            } else {
                loadHomeWelcomePage()
            }
        }

        if (::aiEngine.isInitialized) aiEngine.initEngine()
        maybeRunAsrReferenceBenchmark()
        McpRuntimeBridge(this, webView).start(mainScope)
        HlsLocalQaFixture.showIfRequested(this, mainScope, hlsBrowserReader) { getHlsExportEngine() }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    customFullscreenView != null -> {
                        webView.webChromeClient?.onHideCustomView()
                    }
                    isWebCssFullscreen -> {
                        webView.evaluateJavascript("window.exitLiveSubFullscreen && window.exitLiveSubFullscreen();", null)
                        setImmersiveFullscreen(false)
                    }
                    webView.canGoBack() -> webView.goBack()
                    else -> finish()
                }
            }
        })
    }

    override fun onNewIntent(intent: android.content.Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent?.dataString?.let { url ->
            RuntimeQualityTrace.event("navigation_intent",reason=if(url=="about:blank") "local_blank" else if(url.startsWith("livesub://")) "internal_command" else "external_request")
            if (url == "livesub://fullscreen") {
                setImmersiveFullscreen(true)
                return
            }
            if (url == "livesub://exit_fullscreen") {
                setImmersiveFullscreen(false)
                return
            }
            if (url.startsWith("livesub://sub")) {
                val text = Uri.parse(url).getQueryParameter("text") ?: ""
                if (text.isNotEmpty()) {
                    mainScope.launch {
                        subtitlePacer.enqueueSubtitle(text)
                    }
                }
                return
            }
            if (url.startsWith("javascript:")) {
                webView.evaluateJavascript(url.removePrefix("javascript:"), null)
                return
            }
            if (url.isNotEmpty()) {
                loadWebUrl(url)
            }
        }
    }

    private fun bindViews() {
        webView = findViewById(R.id.webView)
        etUrl = findViewById(R.id.etUrl)
        btnMenu = findViewById(R.id.btnMenu)
        btnClearUrl = findViewById(R.id.btnClearUrl)
        topToolbar = findViewById(R.id.topToolbar)
        pageProgressBar = findViewById(R.id.pageProgressBar)
        fullscreenContainer = findViewById(R.id.fullscreenContainer)
        subtitleOverlayBox = findViewById(R.id.subtitleOverlayBox)
        tvOriginal = findViewById(R.id.tvOriginal)
        tvTranslated = findViewById(R.id.tvTranslated)

        // Tools run from existing persisted configuration and HLS auto-observation.
        // Hide legacy configuration menu to keep the video UI distraction-free.
        btnMenu.visibility = View.GONE
        btnMenu.isClickable = false
        btnMenu.setOnClickListener(null)

        etUrl.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_GO ||
                actionId == EditorInfo.IME_ACTION_DONE ||
                (event != null && event.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                hideKeyboard()
                loadWebUrl(etUrl.text.toString())
                true
            } else false
        }

        btnClearUrl.setOnClickListener {
            etUrl.setText("")
            etUrl.requestFocus()
        }

        etUrl.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                btnClearUrl.visibility = if (s.isNullOrEmpty()) View.GONE else View.VISIBLE
            }
            override fun afterTextChanged(s: android.text.Editable?) {}
        })

        AdBlockAndCorsInterceptor.isUnblockEnabled = true
        AdBlockAndCorsInterceptor.enableProxyOverride(this)
    }

    private fun hideKeyboard() {
        try {
            val imm = getSystemService(INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
            imm?.hideSoftInputFromWindow(etUrl.windowToken, 0)
            etUrl.clearFocus()
        } catch (_: Exception) {}
    }

    private fun updateNavButtons() {
        // Bottom bar removed, keeping method stub
    }

    private fun renderAutomaticSubtitle(text: String, player: HlsPlayback? = null) {
        // Realtime ASR owns this view while enabled; HLS must never overwrite its text.
        if (realtimeTranslationEnabled) return

        val readable = SubtitleReadingPolicy.wordCount(text) >= SubtitleReadingPolicy.MIN_GROUP_WORDS
        val anchored = readable && text.isNotEmpty() && player != null && positionSubtitleInVideo(player)
        val candidate = if (anchored) SubtitleReadingPolicy.formatTwoRows(text) else ""
        val now = android.os.SystemClock.elapsedRealtime()
        val current = automaticHlsVisibleText
        val forceClear = player == null && candidate.isEmpty()
        val elapsed = now - automaticHlsShownAtElapsedMs

        val content = when {
            forceClear -> ""
            candidate == current -> current
            current.isNotEmpty() && elapsed >= 0L &&
                elapsed < SubtitleReadingPolicy.MIN_VISIBLE_MS -> current
            else -> candidate
        }

        if (content != current) {
            automaticHlsVisibleText = content
            automaticHlsShownAtElapsedMs = now
            if (tvTranslated.text.toString() != content) tvTranslated.text = content
        }
        val visibility = if (content.isNotEmpty()) View.VISIBLE else View.GONE
        if (subtitleOverlayBox.visibility != visibility) {
            subtitleOverlayBox.visibility = visibility
            if (visibility == View.VISIBLE) subtitleOverlayBox.bringToFront()
        }
    }

    private fun restoreSubtitleOverlayDefaultPosition() {
        subtitleVideoAnchored = false
        lastSubtitlePlayer = null
        subtitleOverlayBox.translationY = 0f
        subtitleOverlayBox.alpha = 1f
        val root = subtitleOverlayBox.parent as? FrameLayout ?: return
        val params = subtitleOverlayBox.layoutParams as? FrameLayout.LayoutParams ?: return
        val density = resources.displayMetrics.density
        val horizontal = (12 * density).toInt()
        val bottom = (24 * density).toInt()
        params.gravity = android.view.Gravity.BOTTOM or android.view.Gravity.CENTER_HORIZONTAL
        params.width = ViewGroup.LayoutParams.WRAP_CONTENT
        params.setMargins(horizontal, 0, horizontal, bottom)
        subtitleOverlayBox.layoutParams = params
    }

    private fun positionSubtitleInVideo(player: HlsPlayback): Boolean {
        val fullscreen = customFullscreenView != null
        val viewport = if (fullscreen) fullscreenContainer else webView
        val root = subtitleOverlayBox.parent as FrameLayout
        if (viewport.width <= 0 || viewport.height <= 0 || root.height <= 0) return false
        val frame = if (fullscreen) android.graphics.RectF(0f, 0f, 1f, 1f) else
            player.bounds?.let { android.graphics.RectF(it) } ?: return false
        frame.left *= viewport.width
        frame.right *= viewport.width
        frame.top *= viewport.height
        frame.bottom *= viewport.height
        val videoContent = SubtitleVideoAnchor.fit(
            frame.left, frame.top, frame.right, frame.bottom, player.aspect
        )
        frame.set(videoContent.left, videoContent.top, videoContent.right, videoContent.bottom)
        val from = IntArray(2).also(viewport::getLocationInWindow)
        val to = IntArray(2).also(root::getLocationInWindow)
        frame.offset((from[0] - to[0]).toFloat(), (from[1] - to[1]).toFloat())
        val density = resources.displayMetrics.density
        val side = 12 * density
        val inset = SubtitleVideoAnchor.bottomInset(frame.height(), density)
        val left = (maxOf(frame.left, from[0] - to[0].toFloat(), 0f) + side).toInt()
        val right = (minOf(frame.right, from[0] - to[0] + viewport.width.toFloat(), root.width.toFloat()) - side).toInt()
        val bottom = minOf(frame.bottom - inset, from[1] - to[1] + viewport.height.toFloat(), root.height.toFloat())
        val visibleTop = maxOf(frame.top, from[1] - to[1].toFloat(), 0f)
        if (right <= left || bottom - visibleTop < tvTranslated.lineHeight * 2 + subtitleOverlayBox.paddingTop * 2) return false
        val params = subtitleOverlayBox.layoutParams as FrameLayout.LayoutParams
        val bottomMargin = root.height - bottom.toInt()
        val gravity = android.view.Gravity.BOTTOM or android.view.Gravity.LEFT
        if (!subtitleVideoAnchored) subtitleOverlayBox.translationY = 0f
        if (params.gravity != gravity || params.width != right - left || params.leftMargin != left ||
            params.bottomMargin != bottomMargin) {
            params.gravity = gravity
            params.width = right - left
            params.setMargins(left, 0, 0, bottomMargin)
            params.marginStart = left
            params.marginEnd = 0
            subtitleOverlayBox.layoutParams = params
            android.util.Log.d(
                "LiveSub_SubPosition",
                "player_anchor=true fullscreen=" + fullscreen +
                    " video_top=" + frame.top.toInt() +
                    " video_bottom=" + frame.bottom.toInt() +
                    " subtitle_bottom=" + bottom.toInt() +
                    " root_height=" + root.height
            )
        }
        subtitleVideoAnchored = true
        subtitleOverlayBox.alpha = 1f
        return true
    }

    private fun resetAutomaticHls() {
        automaticHlsJob?.cancel()
        lastHlsProbeState = ""
        lastPlayerDiagnosticsState = ""
        playerDiagnosticsPending = false
        automaticHlsTarget = null
        automaticHlsAttempts.clear()
        automaticHlsCues.clear()
        automaticHlsCueBuffer.clear()
        automaticHlsVisibleText = ""
        automaticHlsShownAtElapsedMs = 0L
        receiveEmbeddedPlayback = null
        if (::tvTranslated.isInitialized && !realtimeTranslationEnabled) renderAutomaticSubtitle("")
    }

    private fun readHlsPlayback(json: org.json.JSONObject?, extraUrls: List<String> = emptyList()): HlsPlayback? {
        if (json == null) return null
        val id = json.optString("id").takeIf { it.length in 1..32 } ?: return null
        val src = json.optString("src").takeIf { it.length in 1..8192 } ?: return null
        val seconds = json.optDouble("seconds").takeIf { it.isFinite() && it >= 0 } ?: return null
        val urls = json.optJSONArray("urls")
        val candidates = List(minOf(urls?.length() ?: 0, 64)) { urls?.optString(it).orEmpty() }
        val playedArray = json.optJSONArray("playedDirectories")
        val playedDirectories = List(minOf(playedArray?.length() ?: 0, 64)) {
            playedArray?.optString(it).orEmpty()
        }.mapNotNull { raw ->
            val uri = runCatching { java.net.URI(raw) }.getOrNull()
            if (uri?.scheme == "https" && !uri.host.isNullOrEmpty() && uri.userInfo == null) {
                uri.resolve(".").toString()
            } else null
        }.toSet()
        val bounds = json.optJSONArray("bounds")?.takeIf { it.length() == 4 }?.let { values ->
            val edges = FloatArray(4) { values.optDouble(it).toFloat() }
            if (edges.all { it.isFinite() && it in -100f..100f } && edges[0] < edges[2] && edges[1] < edges[3]) {
                android.graphics.RectF(edges[0], edges[1], edges[2], edges[3])
            } else null
        }
        val aspect = json.optDouble("aspect").toFloat().takeIf { it.isFinite() && it in 0.05f..20f }
        return HlsPlayback(id, src, (seconds * 1000).toLong(), json.optBoolean("playing"),
            HlsSourceDetector.candidates(candidates + extraUrls), playedDirectories, bounds, aspect)
    }

    private fun startAutomaticHlsObservation() {
        mainScope.launch {
            while (isActive) {
                val page = webView.url.orEmpty()
                if (lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) &&
                    page.startsWith("https://") && !isCloudflareChallenge(webView, page)) {
                    observeAutomaticHls(page)
                } else {
                    renderAutomaticSubtitle("")
                }
                delay(if (automaticHlsTarget == null) 750L else 160L)
            }
        }
    }

    private suspend fun observeAutomaticHls(page: String) {
        val generation = hlsDocumentGeneration
        val request = java.util.UUID.randomUUID()
        val players = mutableListOf<HlsPlayback>()
        receiveEmbeddedPlayback = { message ->
            if (message.length <= 128 * 1024 && players.size < 32) {
                val report = runCatching { org.json.JSONObject(message) }.getOrNull()
                if (report?.optString("requestId") == request.toString()) {
                    readHlsPlayback(report.optJSONObject("video"))?.let { players.add(it) }
                }
            }
        }
        try {
            val query = HlsSourceDetector.requestEmbeddedPlayersScript(request, playback = true) +
                "\n" + HlsSourceDetector.playingVideoScript
            val raw = withTimeoutOrNull(1200L) {
                suspendCancellableCoroutine<String?> { continuation ->
                    webView.evaluateJavascript(query) { result ->
                        if (continuation.isActive) continuation.resumeWith(Result.success(result))
                    }
                }
            }
            val video = raw?.let { runCatching { org.json.JSONObject(it) }.getOrNull() }
            readHlsPlayback(video, hlsNetwork.snapshot(page))?.let { players.add(it) }
            delay(90L)
        } finally {
            receiveEmbeddedPlayback = null
        }
        if (generation != hlsDocumentGeneration || webView.url.orEmpty() != page ||
            !lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) {
            renderAutomaticSubtitle("")
            return
        }
        val active = players.distinctBy { it.id to it.src }
        val playing = active.filter { it.playing }
        val target = automaticHlsTarget
        val previousPlayer = target?.player
        val current = playing.singleOrNull() ?: if (playing.isEmpty()) {
            active.singleOrNull { it.id == previousPlayer?.id && it.src == previousPlayer.src }
                ?: active.singleOrNull()
        } else null
        // Only log state transitions. No video URLs, titles or tokens in logcat.
        val sourceKind = when {
            current == null -> "none"
            current.src.startsWith("blob:", ignoreCase = true) -> "blob"
            current.src.startsWith("https://", ignoreCase = true) -> "https"
            else -> "other"
        }
        val probeState = listOf(current?.id.orEmpty(), current?.playing == true,
            sourceKind, current?.urls?.size ?: 0, current?.playedDirectories?.size ?: 0).joinToString(":")
        if (probeState != lastHlsProbeState) {
            lastHlsProbeState = probeState
            android.util.Log.i("LiveSub_HlsProbe",
                "video_detected=" + (current != null) +
                    " playing=" + (current?.playing == true) +
                    " src_kind=" + sourceKind +
                    " observed_hls=" + (current?.urls?.size ?: 0) +
                    " media_directories=" + (current?.playedDirectories?.size ?: 0))
        }
        if (current == null) {
            if (!playerDiagnosticsPending) {
                playerDiagnosticsPending = true
                val diagnosticGeneration = generation
                webView.evaluateJavascript(HlsSourceDetector.playbackDiagnosticsScript) { result ->
                    playerDiagnosticsPending = false
                    if (diagnosticGeneration != hlsDocumentGeneration || webView.url.orEmpty() != page) {
                        return@evaluateJavascript
                    }
                    val diagnostic = runCatching { org.json.JSONObject(result).toString() }
                        .getOrDefault("unavailable")
                    if (diagnostic != lastPlayerDiagnosticsState) {
                        lastPlayerDiagnosticsState = diagnostic
                        android.util.Log.i("LiveSub_PlayerDiag", diagnostic)
                    }
                }
            }
            // Brief WebView scan gaps must not move visible subtitles to the
            // bottom of the phone. Keep the last video anchor until page reset.
            if (realtimeTranslationEnabled && customFullscreenView != null) {
                lastSubtitlePlayer?.let { positionSubtitleInVideo(it) }
            }
            renderAutomaticSubtitle("")
            return
        }
        // Both realtime ASR subtitles and HLS subtitle cues use the same overlay.
        // Position it on the actual player surface even when realtime mode is on.
        lastSubtitlePlayer = current
        val positioned = positionSubtitleInVideo(current)
        if (realtimeTranslationEnabled) {
            // Hide subtitles if the video has been scrolled entirely off-screen.
            // The next successful frame measurement restores them automatically.
            subtitleOverlayBox.alpha = if (positioned) 1f else 0f
        }
        // Video metadata and HLS resource timing arrive asynchronously. A
        // player can be detected before a playlist appears; NEVER skip later
        // scans solely because the player identity did not change.
        val samePlayer = previousPlayer?.id == current.id && previousPlayer.src == current.src
        if (target?.paused == true) {
            if (samePlayer) {
                target.player = current
                renderAutomaticSubtitle(automaticHlsCues.textAt(current.positionMs), current)
            }
            return
        }
        val source = HlsSourceDetector.forPlayback(
            current.src,
            current.urls,
            current.playedDirectories
        )
        if (source == null) {
            if (samePlayer && target != null) {
                renderAutomaticSubtitle(automaticHlsCues.textAt(current.positionMs), current)
            } else {
                renderAutomaticSubtitle("")
            }
            return
        }
        // A stable player is not the same as a stable rendition. Always compare
        // the actual active media playlist; allow a late playlist/variant to start.
        if (target?.source == source) {
            target.player = current
            renderAutomaticSubtitle(automaticHlsCues.textAt(current.positionMs), current)
            return
        }
        automaticHlsCues.clear()
        automaticHlsCueBuffer.clear()
        automaticHlsTarget = null
        if (automaticHlsJob?.isActive == true) {
            automaticHlsJob?.cancel()
            return
        }
        if (hlsExportJob?.isCompleted == false) return
        if (automaticHlsAttempts.size >= 64 || !automaticHlsAttempts.add(source)) return
        val started = AutomaticHlsTarget(source, current)
        automaticHlsTarget = started
        android.util.Log.i("LiveSub_Hls", "Automatic media playlist selected")
        Toast.makeText(this, "Đang tạo phụ đề từ nguồn HLS", Toast.LENGTH_SHORT).show()
        val job = mainScope.launch {
            try {
                val engine = getHlsExportEngine()
                val output = run {
                    var retries = 0
                    while (true) {
                        try {
                            return@run HlsVodSubtitleGenerator(
                                this@MainActivity, engine, hlsBrowserReader, page
                            ).generate(
                                source,
                                onCue = { cue ->
                                    withContext(Dispatchers.Main) {
                                        if (automaticHlsTarget === started) {
                                            if (automaticHlsCues.isEmpty())
                                                android.util.Log.i("LiveSub_Hls", "First subtitle cue ready")
                                            automaticHlsCueBuffer.append(automaticHlsCues, cue)
                                        }
                                    }
                                },
                                onMediaPause = {
                                    withContext(Dispatchers.Main) {
                                        if (automaticHlsTarget === started) started.paused = true
                                    }
                                }
                            ) {}
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: java.io.IOException) {
                            if (retries >= 2 || automaticHlsTarget !== started) throw e
                            retries++
                            android.util.Log.w("LiveSub_HlsResume",
                                "automatic_resume_retry=" + retries +
                                " cause=" + e.javaClass.simpleName)
                            // Restore the committed SRT exactly once on the new
                            // generator run rather than duplicating stale UI cues.
                            automaticHlsCues.clear()
                            automaticHlsCueBuffer.clear()
                            kotlinx.coroutines.delay(1_000L * retries)
                        }
                    }
                    @Suppress("UNREACHABLE_CODE")
                    error("Unreachable HLS retry loop")
                }
                if (automaticHlsTarget === started) {
                    automaticHlsCueBuffer.flush(automaticHlsCues)
                    pendingSubtitles = output.vietnameseSrt
                    pendingOriginalSubtitles = output.originalSrt
                    if (output.pauseReason != null) {
                        started.paused = true
                        val saved = if (output.checkpointSaved) "Đã lưu tiến độ." else "Không lưu được tiến độ mới."
                        Toast.makeText(this@MainActivity,
                            "HLS tạm dừng (" + output.pauseReason + "). " + saved +
                                " Mở lại nguồn hợp lệ để tiếp tục.", Toast.LENGTH_LONG).show()
                    }
                }
            } catch (e: HlsMediaPausedException) {
                if (automaticHlsTarget === started) {
                    started.paused = true
                    automaticHlsCueBuffer.flush(automaticHlsCues)
                    Toast.makeText(this@MainActivity,
                        "HLS tạm dừng (" + e.reason + "). Mở lại nguồn hợp lệ để tiếp tục.",
                        Toast.LENGTH_LONG).show()
                }
            } catch (e: TimeoutCancellationException) {
                if (automaticHlsTarget === started)
                    Toast.makeText(this@MainActivity, "Mô hình phụ đề chưa sẵn sàng", Toast.LENGTH_LONG).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.w("LiveSub_Hls", "Automatic subtitles stopped: ${e.javaClass.simpleName}")
                if (automaticHlsTarget === started) {
                    val reason = e.message?.takeIf { !it.contains("://") }
                    Toast.makeText(this@MainActivity, reason ?: "Không đọc được nguồn HLS này", Toast.LENGTH_LONG).show()
                }
            }
        }
        automaticHlsJob = job
        hlsExportJob = job
    }

    private fun showFullAudioDialog() {
        if (hlsExportJob?.isCompleted == false) {
            if (automaticHlsJob?.isActive == true) {
                androidx.appcompat.app.AlertDialog.Builder(this)
                    .setMessage("Đang tạo phụ đề cho video hiện tại.")
                    .setNegativeButton("Tiếp tục", null)
                    .setPositiveButton("Dừng tạo phụ đề") { _, _ -> automaticHlsJob?.cancel() }
                    .show()
            } else Toast.makeText(this, "Đang xử lý một nguồn HLS", Toast.LENGTH_SHORT).show()
            return
        }
        val pageUrl = webView.url.orEmpty()
        val pageGeneration = hlsDocumentGeneration
        val input = EditText(this).apply {
            hint = "https://.../video.m3u8"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine(true)
            selectAll()
        }
        val info = TextView(this).apply {
            text = "Tạo phụ đề hoặc lưu âm thanh toàn phim từ nguồn HLS được phép tải."
            setPadding(20, 20, 20, 12)
        }
        val detectionStatus = TextView(this).apply {
            text = "Đang nhận diện nguồn HLS trên trang…"
            setPadding(20, 0, 20, 12)
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(35, 18, 35, 10)
            addView(info)
            addView(detectionStatus)
            addView(input)
        }
        val dialog = androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Xuất từ nguồn HLS")
            .setView(container)
            .setNegativeButton("Đóng", null)
            .setPositiveButton("Tạo SRT", null)
            .setNeutralButton("Xuất M4A", null)
        if (pendingAudioFile?.isFile == true) container.addView(Button(this).apply {
            text = "Lưu lại M4A"
            setOnClickListener { audioFileLauncher.launch("film_audio.m4a") }
        })
        if (pendingSubtitles != null) container.addView(Button(this).apply {
            text = "Lưu lại SRT"
            setOnClickListener { subtitleFileLauncher.launch("phu_de_vi.srt") }
        })
        if (pendingOriginalSubtitles != null) container.addView(Button(this).apply {
            text = "Lưu SRT gốc"
            setOnClickListener { originalSubtitleFileLauncher.launch("phu_de_goc.srt") }
        })
        val shown = dialog.create()
        fun begin(subtitles: Boolean) {
            val url = HlsSourceDetector.candidates(listOf(input.text.toString())).singleOrNull()
            if (url == null) {
                input.error = "Cần URL HTTPS của media playlist .m3u8"
            } else if (hlsDocumentGeneration != pageGeneration || webView.url.orEmpty() != pageUrl ||
                isCloudflareChallenge(webView, pageUrl)) {
                detectionStatus.text = "Trang đã đổi hoặc đang xác minh. Hãy mở lại Menu khi trang sẵn sàng."
            } else {
                shown.dismiss()
                if (subtitles) startHlsSubtitleExport(url, pageUrl) else startFullAudioExport(url)
            }
        }
        shown.setOnShowListener {
            shown.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener { begin(true) }
            shown.getButton(androidx.appcompat.app.AlertDialog.BUTTON_NEUTRAL).setOnClickListener { begin(false) }
        }
        shown.show()
        var autoFilled: String? = null
        var scanCount = 0
        var detected = emptyList<String>()
        fun isCurrent() = shown.isShowing && hlsDocumentGeneration == pageGeneration &&
            webView.url.orEmpty() == pageUrl
        fun updateDetectionStatus(message: String) {
            if (detectionStatus.text.toString() != message) detectionStatus.text = message
        }
        fun applyDetection(candidates: List<String>) {
            if (!isCurrent() || isCloudflareChallenge(webView, pageUrl)) return
            detected = HlsSourceDetector.candidates(detected + candidates).take(64)
            val previousAuto = autoFilled
            val current = input.text.toString()
            if (current.isBlank() || current == previousAuto) {
                val suggested = HlsSourceDetector.autofill(detected)
                if (suggested.orEmpty() != current) {
                    input.setText(suggested.orEmpty())
                    input.setSelection(input.text.length)
                }
                autoFilled = suggested
            }
            when (detected.size) {
                1 -> updateDetectionStatus(if (HlsSourceDetector.isNamedMaster(detected.single()))
                    "Đã thấy playlist tổng. Nếu chưa phát video, hãy đóng Menu, bấm Play rồi mở lại."
                else "Đã nhận diện URL HLS.")
                0 -> updateDetectionStatus(if (scanCount < 40)
                    "Đang chờ trang công bố nguồn HLS…"
                else "Chưa thấy nguồn HLS. Nếu trang chỉ nạp nguồn khi phát, hãy đóng Menu, bấm Play rồi mở lại.")
                else -> {
                    updateDetectionStatus("Có ${detected.size} URL HLS. Nhấn để chọn nguồn khác.")
                    detectionStatus.setOnClickListener {
                        if (isCurrent()) {
                            val choices = detected.toTypedArray()
                            androidx.appcompat.app.AlertDialog.Builder(this@MainActivity)
                                .setTitle("Chọn media playlist")
                                .setItems(choices.map { url ->
                                    runCatching { java.net.URI(url).let { it.host + it.path } }.getOrDefault("HLS")
                                }.toTypedArray()) { _, which ->
                                    if (isCurrent()) {
                                        autoFilled = null
                                        input.setText(choices[which])
                                        input.setSelection(input.text.length)
                                    }
                                }.show()
                        }
                    }
                }
            }
        }
        val direct = HlsSourceDetector.candidates(listOf(pageUrl))
        if (direct.isNotEmpty()) {
            applyDetection(direct)
        } else if (isCloudflareChallenge(webView, pageUrl)) {
            detectionStatus.text = "Trang chưa sẵn sàng; không nhận diện trong bước xác minh."
        } else {
            // Inspect declared media and the current document's ordinary resource timing.
            // Never initiate requests, decode private player configuration, or bypass access checks.
            val frameRequest = java.util.UUID.randomUUID()
            fun readCandidates(array: org.json.JSONArray): List<String> =
                (0 until minOf(array.length(), 64)).map { array.optString(it, "") }
            receiveEmbeddedHls = { message ->
                if (isCurrent() && message.length <= 128 * 1024) {
                    val report = runCatching { org.json.JSONObject(message) }.getOrNull()
                    if (report?.optString("requestId") == frameRequest.toString()) {
                        report.optJSONArray("urls")?.let { applyDetection(readCandidates(it)) }
                    }
                }
            }
            shown.setOnDismissListener { receiveEmbeddedHls = null }
            val scanScript = HlsSourceDetector.requestEmbeddedPlayersScript(frameRequest) +
                "\n" + HlsSourceDetector.declaredSourcesScript
            fun scan() {
                if (!isCurrent()) return
                scanCount++
                webView.evaluateJavascript(scanScript) { raw ->
                    if (!isCurrent()) return@evaluateJavascript
                    val candidates = runCatching {
                        readCandidates(org.json.JSONArray(raw ?: "[]"))
                    }.getOrDefault(emptyList())
                    applyDetection(candidates + hlsNetwork.snapshot(pageUrl))
                    if (scanCount < 40 && isCurrent()) webView.postDelayed({ scan() }, 750L)
                }
            }
            applyDetection(hlsNetwork.snapshot(pageUrl))
            scan()
        }
    }

    private fun maybeRunAsrReferenceBenchmark() {
        if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) return
        val marker = java.io.File(filesDir, "asr_reference_bench.enabled")
        if (!marker.isFile || !marker.delete()) return
        mainScope.launch {
            try {
                val fixtures = withContext(Dispatchers.IO) {
                    (1..3).mapNotNull { id ->
                        val pcm = java.io.File(filesDir, "asr_ref_" + id + ".pcm")
                        val txt = java.io.File(filesDir, "asr_ref_" + id + ".txt")
                        if (!pcm.isFile || !txt.isFile ||
                            pcm.length() !in 2L..768000L || pcm.length() % 2 != 0L ||
                            txt.length() !in 1L..2048L) null
                        else {
                            val data = java.nio.ByteBuffer.wrap(pcm.readBytes())
                                .order(java.nio.ByteOrder.LITTLE_ENDIAN)
                            val samples = FloatArray(data.remaining() / 2) { data.short / 32768f }
                            Triple(id, samples, txt.readText(Charsets.UTF_8))
                        }
                    }
                }
                val router = BalancedHlsAsr(this@MainActivity, getHlsExportEngine())
                for ((id, samples, reference) in fixtures) router.referenceBenchmark(samples, reference, id)
                android.util.Log.i("LiveSub_ASRBench", "reference_bench_complete fixtures=" + fixtures.size)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.w("LiveSub_ASRBench", "reference_bench_failed=" + e.javaClass.simpleName)
            }
        }
    }

    private suspend fun getHlsExportEngine(): AsrTranslatorEngine {
        val (engine, ready) = exportEngine ?: run {
            val initialized = CompletableDeferred<Boolean>()
            val batchEngine = AsrTranslatorEngine(
                context = this,
                onResultCallback = { _, _, _, _ -> },
                onStatusCallback = { if (it.startsWith("⚠️")) initialized.complete(false) }
            )
            batchEngine.initEngine { initialized.complete(true) }
            (batchEngine to initialized).also { exportEngine = it }
        }
        val cloudPrefs = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
        engine.groqFreeApiKey = cloudPrefs.getString("groq_api_keys", AsrTranslatorEngine.DEFAULT_GROQ_KEYS).orEmpty()
        engine.geminiApiKeys = cloudPrefs.getString("gemini_api_keys", "").orEmpty()
        engine.cloudflareAccountId = cloudPrefs.getString("cloudflare_account_id", "").orEmpty()
        engine.cloudflareApiToken = cloudPrefs.getString("cloudflare_api_token", "").orEmpty()
        android.util.Log.i("LiveSub_HlsProvider", "configured_groq=" +
            GroqKeyConfig.validKeyCount(engine.groqFreeApiKey) +
            " configured_backup_cloud=" +
            HlsCloudProviderRouter.providers(engine.geminiApiKeys,
                engine.cloudflareAccountId, engine.cloudflareApiToken).size)
        if (!withTimeout(60_000L) { ready.await() }) {
            engine.release()
            exportEngine = null
            error("Không nạp được mô hình nhận dạng")
        }
        return engine
    }

    private fun startHlsSubtitleExport(url: String, page: String) {
        if (hlsExportJob?.isCompleted == false) return
        val progressDialog = androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Đang tạo phụ đề")
            .setMessage("Đang nạp mô hình nhận dạng…")
            .setNegativeButton("Hủy") { _, _ -> hlsExportJob?.cancel() }
            .setCancelable(false)
            .show()
        hlsExportJob = mainScope.launch {
            try {
                val engine = getHlsExportEngine()
                progressDialog.setMessage("Đang đọc media playlist…")
                val output = HlsVodSubtitleGenerator(this@MainActivity, engine, hlsBrowserReader, page).generate(url) { progress ->
                    withContext(Dispatchers.Main) {
                        progressDialog.setMessage("Đã xử lý ${progress.processed}/${progress.total} đoạn · ${progress.subtitles} phụ đề")
                    }
                }
                if (output.pauseReason != null) {
                    if (output.vietnameseSrt.isNotBlank()) {
                        pendingSubtitles = output.vietnameseSrt
                        pendingOriginalSubtitles = output.originalSrt
                    }
                    val saved = if (output.checkpointSaved) "Đã lưu tiến độ." else "Không lưu được tiến độ mới."
                    Toast.makeText(this@MainActivity,
                        "HLS tạm dừng (" + output.pauseReason + "). " + saved +
                            " Mở lại nguồn hợp lệ để tiếp tục.", Toast.LENGTH_LONG).show()
                } else {
                    check(output.vietnameseSrt.isNotBlank()) { "Không tạo được phụ đề tiếng Việt từ nguồn này" }
                    pendingSubtitles = output.vietnameseSrt
                    pendingOriginalSubtitles = output.originalSrt
                    subtitleFileLauncher.launch("phu_de_vi.srt")
                }
            } catch (_: TimeoutCancellationException) {
                Toast.makeText(this@MainActivity, "Mô hình nhận dạng chưa sẵn sàng. Có thể thử lại.", Toast.LENGTH_LONG).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                androidx.appcompat.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("Không thể tạo phụ đề")
                    .setMessage(e.message?.takeIf { !it.contains("://") } ?: "Không đọc được nguồn HLS.")
                    .setPositiveButton("OK", null)
                    .show()
            } finally {
                progressDialog.dismiss()
            }
        }
    }

    private fun startFullAudioExport(url: String) {
        if (hlsExportJob?.isCompleted == false) return
        webView.evaluateJavascript("document.querySelectorAll('video').forEach(v => v.pause())", null)
        val progressDialog = androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Đang lấy âm thanh toàn phim")
            .setMessage("Đọc playlist...")
            .setNegativeButton("Hủy") { _, _ -> hlsExportJob?.cancel() }
            .setCancelable(false)
            .create()
        progressDialog.show()
        val exporter = FullFilmAudioExporter(this)
        hlsExportJob = mainScope.launch {
            try {
                val output = exporter.export(url) { progress ->
                    withContext(Dispatchers.Main) {
                        progressDialog.setMessage("Đã lấy ${progress.processed}/${progress.total} đoạn\n" +
                            "Âm thanh: ${progress.seconds.toLong()} giây")
                    }
                }
                progressDialog.dismiss()
                pendingAudioFile = output.file
                Toast.makeText(this@MainActivity,
                    "Đã kiểm tra ${output.segments} đoạn, ${output.durationSeconds.toLong()} giây audio. Chọn nơi lưu.",
                    Toast.LENGTH_LONG).show()
                audioFileLauncher.launch("film_audio.m4a")
            } catch (_: CancellationException) {
                progressDialog.dismiss()
                Toast.makeText(this@MainActivity, "Đã hủy, không xuất file thiếu", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                progressDialog.dismiss()
                android.util.Log.e("LiveSubAudio", "Audio export failed: " + e.javaClass.simpleName)
                androidx.appcompat.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("Không thể xuất âm thanh toàn phim")
                    .setMessage(e.message?.takeIf { !it.contains("://") } ?: "Nguồn media không được hỗ trợ hoặc lỗi truy cập")
                    .setPositiveButton("OK", null)
                    .show()
            }
        }
    }

    private fun showGeminiApiDialog() {
        val prefs = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
        val input = EditText(this).apply {
            hint = "Hai Gemini API Key, ngăn cách bằng dấu ;"
            setText(aiEngine.geminiApiKeys)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or
                android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Gemini Flash-Lite")
            .setMessage("Có thể lưu tối đa hai key dự phòng. Quota áp dụng theo dự án Google.")
            .setView(input)
            .setPositiveButton("Lưu") { _, _ ->
                val keys = input.text.toString().trim()
                aiEngine.geminiApiKeys = keys
                prefs.edit().putString("gemini_api_keys", keys).apply()
                Toast.makeText(this, "Đã lưu Gemini", Toast.LENGTH_SHORT).show()
            }
            .setNeutralButton("Xóa") { _, _ ->
                aiEngine.geminiApiKeys = ""
                prefs.edit().remove("gemini_api_keys").apply()
            }
            .setNegativeButton("Hủy", null).show()
    }

    private fun showCloudflareApiDialog() {
        val density = resources.displayMetrics.density
        val padding = (16 * density).toInt()
        val prefs = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
        val account = EditText(this).apply {
            hint = "1-2 Account ID, ngăn cách bằng dấu ;"
            setSingleLine(true)
            setText(aiEngine.cloudflareAccountId)
        }
        val token = EditText(this).apply {
            hint = "1-2 Workers AI Token, ngăn cách bằng dấu ;"
            setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or
                android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            setText(aiEngine.cloudflareApiToken)
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
            addView(account, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            addView(token, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Cloudflare Workers AI")
            .setMessage("Dịch batch dự phòng khi Groq không dùng được và biên tập Worker 9. " +
                "Cần Account ID cùng API Token có quyền Workers AI. " +
                "Tên miền riêng không thay thế Account ID. " +
                "Model: @cf/meta/llama-3.1-8b-instruct.")
            .setView(content)
            .setPositiveButton("Lưu và kiểm tra") { _, _ ->
                val id = account.text.toString().trim()
                val key = token.text.toString().trim()
                if (!HlsCloudProviderRouter.configured("", id, key)) {
                    Toast.makeText(this, "Account ID hoặc Token thiếu/sai định dạng", Toast.LENGTH_LONG).show()
                } else {
                    aiEngine.cloudflareAccountId = id
                    aiEngine.cloudflareApiToken = key
                    prefs.edit()
                        .putString("cloudflare_account_id", id)
                        .putString("cloudflare_api_token", key)
                        .apply()
                    Toast.makeText(this, "Đã lưu. Đang kiểm tra Cloudflare...", Toast.LENGTH_SHORT).show()
                    mainScope.launch {
                        val result = withContext(Dispatchers.IO) {
                            CloudflareWorkersAiClient().infer(
                                id.split(';').first().trim(), key.split(';').first().trim(),
                                "Reply with exactly OK.", "OK", 64)
                        }
                        if (id != aiEngine.cloudflareAccountId ||
                            key != aiEngine.cloudflareApiToken) return@launch
                        val message = when {
                            result.httpStatus == 200 && result.text.isNotBlank() ->
                                "Cloudflare API hoạt động. Có thể dùng cho dịch batch."
                            result.httpStatus == 401 ->
                                "Cloudflare 401: API Token không hợp lệ."
                            result.httpStatus == 403 ->
                                "Cloudflare 403: kiểm tra quyền Workers AI/Account ID/gói."
                            result.httpStatus == 429 ->
                                "Cloudflare 429: đã chạm hạn mức. Chờ reset quota."
                            else ->
                                "Cloudflare chưa kết nối: HTTP " + result.httpStatus +
                                    " (" + result.status + ")"
                        }
                        Toast.makeText(this@MainActivity, message, Toast.LENGTH_LONG).show()
                    }
                }
            }
            .setNeutralButton("Xóa cấu hình") { _, _ ->
                aiEngine.cloudflareAccountId = ""
                aiEngine.cloudflareApiToken = ""
                prefs.edit()
                    .remove("cloudflare_account_id")
                    .remove("cloudflare_api_token")
                    .apply()
                Toast.makeText(this, "Đã xóa cấu hình Cloudflare", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showGroqApiKeyDialog() {
        val input = EditText(this).apply {
            hint = "Dán một Groq API Key (gsk_...) vào đây"
            setText(aiEngine.groqFreeApiKey)
            setPadding(40, 30, 40, 30)
            setTextColor(0xFFFFFFFF.toInt())
            setBackgroundColor(0xFF333333.toInt())
        }
        val container = FrameLayout(this).apply {
            setPadding(40, 20, 40, 10)
            addView(input)
        }

        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Groq AI — dịch theo ngữ cảnh")
            .setMessage(
                (if (GroqKeyConfig.parse(aiEngine.groqFreeApiKey).isEmpty())
                    "Chưa cấu hình key. Hiện chỉ dịch thông thường, không có AI ngữ cảnh."
                else "Đã cấu hình key; khả năng kết nối được xác định khi dịch.") +
                "\n\nAI dùng tối đa 18 lượt thoại nguồn gần nhất. Groq tính RPM/TPM theo tổ chức, không theo từng key; ứng dụng luân phiên tối đa 9 key nhưng không nhân hạn mức của một tổ chức."
            )
            .setView(container)
            .setPositiveButton("Lưu Key") { _, _ ->
                val newKey = input.text.toString().trim()
                aiEngine.groqFreeApiKey = newKey
                getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE).edit().putString("groq_api_keys", newKey).apply()
                val msg = when {
                    newKey.isBlank() -> "Đã chuyển về chế độ dịch thông thường."
                    GroqKeyConfig.parse(newKey).isEmpty() -> "Key không đúng định dạng. AI ngữ cảnh chưa hoạt động."
                    GroqKeyConfig.validKeyCount(newKey) > 1 ->
                        "Đã lưu các key; app luân phiên nhưng không cộng hạn mức theo key."
                    else -> "Đã lưu key; chưa xác nhận kết nối Groq."
                }
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
                if (GroqKeyConfig.parse(newKey).isNotEmpty()) {
                    mainScope.launch {
                        val status = withContext(Dispatchers.IO) {
                            GroqCredentialVerifier.check(newKey)
                        }
                        // Do not display a result after the user has changed keys again.
                        if (aiEngine.groqFreeApiKey != newKey) return@launch
                        val resultText = when (status) {
                            GroqCredentialVerifier.Status.VALID ->
                                "Groq xác thực khóa thành công. Cần chạy dịch để kiểm tra model."
                            GroqCredentialVerifier.Status.UNAUTHORIZED ->
                                "Groq HTTP 401: khóa không hợp lệ hoặc đã bị thu hồi. Hãy tạo khóa mới."
                            GroqCredentialVerifier.Status.FORBIDDEN ->
                                "Groq HTTP 403: khóa không có quyền truy cập. Kiểm tra tài khoản/tổ chức."
                            GroqCredentialVerifier.Status.RATE_LIMITED ->
                                "Groq HTTP 429: đã chạm hạn mức. Thử lại sau theo giới hạn tổ chức."
                            GroqCredentialVerifier.Status.NETWORK_ERROR ->
                                "Không kết nối được Groq để kiểm tra. Giữ nguyên khóa đã lưu."
                            else -> "Groq chưa xác minh được khóa. Thử lại sau."
                        }
                        Toast.makeText(this@MainActivity, resultText, Toast.LENGTH_LONG).show()
                    }
                }
            }
            .setNeutralButton("Xóa key") { _, _ ->
                aiEngine.groqFreeApiKey = AsrTranslatorEngine.DEFAULT_GROQ_KEYS
                input.setText(AsrTranslatorEngine.DEFAULT_GROQ_KEYS)
                getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE).edit().putString("groq_api_keys", AsrTranslatorEngine.DEFAULT_GROQ_KEYS).apply()
                Toast.makeText(this, "Đã xóa key. AI ngữ cảnh chưa hoạt động.", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun isCloudflareChallenge(view: WebView?, url: String?): Boolean {
        val u = url?.lowercase() ?: ""
        if (u.contains("/cdn-cgi/") || u.contains("__cf_chl") || u.contains("challenges.cloudflare")) return true
        val title = view?.title?.lowercase() ?: ""
        val challengeTitles = listOf(
            "just a moment", "chờ một chút", "xác minh", "verifying", "security check",
            "attention required", "cloudflare", "un momento", "un instant", "bitte warten",
            "稍后", "少しお待ちください", "ddos-guard"
        )
        if (challengeTitles.any { title.contains(it) }) return true
        return false
    }

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun setupSilentWebView() {
        WebView.setWebContentsDebuggingEnabled(true)
        webView.setLayerType(View.LAYER_TYPE_NONE, null)

        // Chromium can retain old HTML after the site's hashed CSS/JS assets have
        // expired or were negatively cached as HTTP 403. A native browser-cache
        // clear followed by reload restored the site layout in the emulator.
        // Repair it once per app version, BEFORE the first navigation. Cookies,
        // localStorage, HLS cache, subtitle history and user settings are retained.
        try {
            val version = packageManager.getPackageInfo(packageName, 0).versionName ?: "unknown"
            val prefs = getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE)
            val cacheMarker = "webview_resource_cache_repaired_version"
            if (prefs.getString(cacheMarker, null) != version) {
                webView.clearCache(true)
                prefs.edit().putString(cacheMarker, version).apply()
                android.util.Log.i("LiveSub_WebUi", "resource_cache_repair=success version=" + version)
            }
        } catch (error: Exception) {
            android.util.Log.w("LiveSub_WebUi", "resource_cache_repair=failed " + error.javaClass.simpleName)
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            useWideViewPort = true
            loadWithOverviewMode = true
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(true)
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

            // Avoid a forged Chrome UA that conflicts with the real WebView TLS
            // signature, navigator.userAgentData and Chrome client hints.
            val platformUa = WebSettings.getDefaultUserAgent(this@MainActivity)
            userAgentString = platformUa
            AdBlockAndCorsInterceptor.currentUserAgent = platformUa
        }

        // Triệt tiêu header "X-Requested-With: com.example.livesub" trên toàn bộ request của WebView
        // Cloudflare Turnstile sẽ coi ứng dụng là Google Chrome độc lập 100%, không bị kẹt vòng lặp xác minh
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                WebSettingsCompat.setRequestedWithHeaderOriginAllowList(webView.settings, emptySet())
            }
        } catch (e: Exception) {
            android.util.Log.w("LiveSub_Net", "Không thể tắt X-Requested-With: ${e.message}")
        }

        // Keep platform User-Agent Client Hints unmodified so verification and
        // CSS/JavaScript are requested with a consistent browser fingerprint.
        // Android WebView supplies and maintains its own metadata.

        hlsBrowserReader = HlsBrowserSegmentReader(webView)
        webView.addJavascriptInterface(hlsBrowserReader, "LiveSubHlsBridge")
        if (::aiEngine.isInitialized) {
        audioBridge = WebAudioTapBridge(
                aiEngine = aiEngine,
                onFullscreenToggle = { isFullscreen ->
                    mainScope.launch {
                        setImmersiveFullscreen(isFullscreen)
                    }
                },
                onCaptchaSolved = { answer ->
                    mainScope.launch {
                        val safeAns = answer.replace("'", "")
                        val jsFill = """
                            document.querySelectorAll('iframe').forEach(f => {
                                try { f.contentWindow.postMessage({ type: 'LIVESUB_CAPTCHA_SOLVED', answer: '$safeAns' }, '*'); } catch(e) {}
                            });
                        """.trimIndent()
                        webView.evaluateJavascript(jsFill, null)
                    }
                },
                onRequestNativeTouch = { x, y ->
                    performNativeTouchAt(x, y)
                },
                onCachedSubFound = { cached ->
                    mainScope.launch {
                        subtitlePacer.enqueueSubtitle(cached.text, isSubordinateOrFemale = cached.isSubordinateOrFemale)
                    }
                }
            )
        webView.addJavascriptInterface(audioBridge, "AndroidAudioBridge")
        }

        // Đảm bảo window.chrome tồn tại ở Document Start giống Google Chrome thật (loại bỏ cờ bot của Cloudflare Turnstile)
        // và tiêm các script Audio Tap Bridge & Captcha Solver vào mọi frame/iframe con (*)
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(webView, HlsSourceDetector.observeResourcesScript, setOf("*"))
                // No fake Chrome properties: use the actual WebView browser identity.
                WebViewCompat.addDocumentStartJavaScript(webView, PopupAdPolicy.earlyStyleScript(), setOf("*"))
                WebViewCompat.addDocumentStartJavaScript(webView, CaptchaStealthAndSolver.getStealthAndAutoSolveScript(), setOf("*"))
                if (realtimeTranslationEnabled) WebViewCompat.addDocumentStartJavaScript(webView, WebAudioTapBridge.getInjectionScript(isSilentMode), setOf("*"))
            }
        } catch (e: Exception) {
            android.util.Log.w("LiveSub_Net", "Không thể addDocumentStartJavaScript: ${e.message}")
        }
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
                WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(webView, "LiveSubHlsSources", setOf("*")) {
                    _, message, origin, isMainFrame, _ ->
                    if (!isMainFrame && origin.scheme == "https") {
                        message.data?.let {
                            receiveEmbeddedHls?.invoke(it)
                            receiveEmbeddedPlayback?.invoke(it)
                        }
                    }
                }
                WebViewCompat.addDocumentStartJavaScript(
                    webView, HlsSourceDetector.scanEmbeddedPlayersScript, setOf("*")
                )
            }
        } catch (e: Exception) {
            android.util.Log.w("LiveSub_Net", "Không thể theo dõi nguồn HLS trong iframe", e)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                hlsDocumentGeneration++
                resetAutomaticHls()
                if (::pageProgressBar.isInitialized) pageProgressBar.visibility = View.VISIBLE
                updateNavButtons()
                resetForPage(url)
                hlsNetwork.reset(url.orEmpty(), force = true)
                RuntimeQualityTrace.event("navigation_started",reason=if(url=="about:blank")"local_blank" else if(url?.startsWith("https://")==true||url?.startsWith("http://")==true)"remote_page" else "other")
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val urlStr = request?.url?.toString() ?: ""
                if (request?.isForMainFrame == false && request.method.equals("GET", true) &&
                    hlsBrowserReader.isFetching(urlStr)) {
                    // Let Chromium enforce the site's normal response and CORS rules.
                    return null
                }
                if (request != null && !request.isForMainFrame && request.method.equals("GET", true)) {
                    val referer = request.requestHeaders.entries.firstOrNull { it.key.equals("Referer", true) }?.value
                    hlsNetwork.observe(urlStr, referer)
                }
                if (urlStr.contains("livesub.local/video.mp4")) {
                    val localResponse = serveLocalSampleVideo(request)
                    if (localResponse != null) return localResponse
                }
                // Do not log complete HLS URLs or their query credentials.
                android.util.Log.d("LiveSub_Net", "REQ host=${request?.url?.host} isMain=${request?.isForMainFrame}")
                if (request != null) {
                    val intercepted = AdBlockAndCorsInterceptor.intercept(request)
                    if (intercepted != null) return intercepted
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                if (view == null || request == null) return false

                val targetUrl = request.url.toString()
                val targetHost = request.url.host?.lowercase() ?: ""
                val currentHost = Uri.parse(view.url ?: "").host?.lowercase() ?: ""

                if (request.isForMainFrame && PopupAdPolicy.blockMainNavigation(
                        currentHost, targetHost, request.url.path.orEmpty(), request.url.scheme.orEmpty())) {
                    android.util.Log.i("LiveSub_AdBlock", "Popup redirect blocked: host=$targetHost")
                    return true
                }
                if (PopupAdPolicy.isTargetSite(currentHost) &&
                    PopupAdPolicy.isChallenge(targetHost, request.url.path.orEmpty())) {
                    return false
                }
                if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
                    return true
                }

                if (targetUrl.contains("/pop?url=") || targetUrl.contains("/pop?") || AdBlockAndCorsInterceptor.isSuspiciousRedirectUrl(targetHost, targetUrl)) {
                    android.util.Log.i("LiveSub_AdBlock", "🛡️ [Redirect Guard] Đã chặn redirect chuyển hướng quảng cáo: $targetUrl")
                    return true
                }

                if (AdBlockAndCorsInterceptor.isUnblockEnabled &&
                    AdBlockAndCorsInterceptor.isGeoblockedDomain(targetHost) &&
                    !targetUrl.contains("translate.google") &&
                    !targetUrl.contains("translate.goog")
                ) {
                    val proxyUrl = AdBlockAndCorsInterceptor.buildGoogleTranslateUrl(targetUrl)
                    mainScope.launch {
                        try {
                            Toast.makeText(
                                this@MainActivity,
                                "🌐 Mở qua Google Translate (vượt chặn IP CloudFront)",
                                Toast.LENGTH_SHORT
                            ).show()
                        } catch (_: Exception) {}
                        etUrl.setText(targetUrl)
                    }
                    view.loadUrl(proxyUrl)
                    return true
                }

                if (request.isForMainFrame && currentHost.isNotEmpty() && !currentHost.contains("google.")) {
                    val baseCurrent = extractBaseDomain(currentHost)
                    val baseTarget = extractBaseDomain(targetHost)

                    val isSameSite = (baseCurrent == baseTarget) ||
                            targetHost.endsWith(".translate.goog") ||
                            (baseCurrent.startsWith("missav.") && baseTarget.startsWith("missav."))
                    if (!isSameSite) {
                        android.util.Log.i("LiveSub_AdBlock", "🛡️ [SameSite Guard] Đã chặn clickjacking nhảy domain lạ: $currentHost -> $targetHost ($targetUrl)")
                        return true
                    }
                }

                return false
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true && AdBlockAndCorsInterceptor.isUnblockEnabled) {
                    val failedUrl = request.url.toString()
                    val host = request.url.host?.lowercase() ?: ""
                    if (!AdBlockAndCorsInterceptor.isNativeBypassDomain(host) && !failedUrl.contains(".translate.goog")) {
                        val tunnelUrl = AdBlockAndCorsInterceptor.buildGoogleTunnelUrl(failedUrl)
                        if (tunnelUrl != null) {
                            mainScope.launch {
                                try {
                                    Toast.makeText(
                                        this@MainActivity,
                                        "🛡️ Không thể truy cập trực tiếp $host → Đang mở qua Google Tunnel...",
                                        Toast.LENGTH_SHORT
                                    ).show()
                                } catch (_: Exception) {}
                                view?.loadUrl(tunnelUrl)
                            }
                        }
                    }
                }
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: WebResourceResponse?
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                val urlStr = request?.url?.toString() ?: ""
                val path = request?.url?.path?.lowercase() ?: ""
                val statusCode = errorResponse?.statusCode ?: 0
                val isCssOrJs = path.endsWith(".css") || path.endsWith(".js")

                // Lưu ý: Tuyệt đối KHÔNG tự ý view?.reload() khi subresource gặp 403,
                // vì sẽ phá vỡ phiên giải Cloudflare Turnstile và gây vòng lặp vô tận (infinite captcha loop).

                if (request?.isForMainFrame == true && AdBlockAndCorsInterceptor.isUnblockEnabled &&
                    (statusCode == 403 || statusCode == 451)
                ) {
                    val failingUrl = request.url.toString()
                    val host = request.url.host?.lowercase() ?: ""

                    val isCloudFrontGeoBlock = AdBlockAndCorsInterceptor.isGeoblockedDomain(host) ||
                            errorResponse?.responseHeaders?.any { (k, v) ->
                                (k.equals("Server", ignoreCase = true) && v.contains("CloudFront", ignoreCase = true)) ||
                                (k.equals("X-Cache", ignoreCase = true) && v.contains("cloudfront", ignoreCase = true))
                            } == true

                    val isCloudflareChallenge = errorResponse?.responseHeaders?.any { (k, _) ->
                        k.equals("cf-mitigated", ignoreCase = true)
                    } == true

                    if (isCloudFrontGeoBlock && !isCloudflareChallenge && !host.contains("translate.goog") && !host.contains("google.com")) {
                        val proxyUrl = AdBlockAndCorsInterceptor.buildGoogleTranslateUrl(failingUrl)
                        mainScope.launch {
                            try {
                                Toast.makeText(
                                    this@MainActivity,
                                    "🌐 Chặn IP ($host 403) → Đang tự động mở qua Google Translate proxy...",
                                    Toast.LENGTH_LONG
                                ).show()
                            } catch (_: Exception) {}
                            view?.loadUrl(proxyUrl)
                        }
                    }
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (::pageProgressBar.isInitialized) pageProgressBar.visibility = View.GONE
                updateNavButtons()
                RuntimeQualityTrace.event("navigation_finished",reason=if(url=="about:blank")"local_blank" else if(url?.startsWith("https://")==true||url?.startsWith("http://")==true)"remote_page" else "other")
                CookieManager.getInstance().flush()

                if (isCloudflareChallenge(view, url)) {
                    android.util.Log.i("LiveSub_Net", "🛡️ [Cloudflare Guard] Đang ở trang xác minh Cloudflare (${view?.title}) -> Bỏ qua toàn bộ script injection.")
                    return
                }

                // Kiểm tra trực tiếp trên DOM: nếu có cờ _cf_chl_opt hoặc thẻ Turnstile thì tuyệt đối không inject
                view?.evaluateJavascript("(typeof window._cf_chl_opt !== 'undefined') || (!!document.querySelector('input[name=\"cf-turnstile-response\"]'))") { isCf ->
                    if (isCf == "true") {
                        android.util.Log.i("LiveSub_Net", "🛡️ [Cloudflare Guard] Phát hiện window._cf_chl_opt trên DOM -> Tuyệt đối không can thiệp.")
                        return@evaluateJavascript
                    }

                    val displayUrl = if (url != null && url.contains(".translate.goog")) {
                        AdBlockAndCorsInterceptor.extractOriginalUrlFromTranslate(url)
                    } else url

                    if (displayUrl != null && (displayUrl.startsWith("http://") || displayUrl.startsWith("https://")) && !displayUrl.contains("livesub.local")) {
                        etUrl.setText(displayUrl)
                        if (::aiEngine.isInitialized) {
                        val metadataSession = aiEngine.currentSessionId()
                        HierarchyPronounResolver.updatePageUrl(displayUrl)
                        if (::aiEngine.isInitialized) aiEngine.updatePreferredLanguage(HierarchyPronounResolver.isJapanesePreferredSite)

                        val extractMetaJs = """
                            (function() {
                                const h1 = document.querySelector('h1')?.innerText?.trim() || '';
                                const ogTitle = document.querySelector('meta[property="og:title"]')?.content?.trim() || '';
                                const docTitle = (document.title || '').trim();
                                const descMeta = document.querySelector('meta[name="description"], meta[property="og:description"]')?.content?.trim() || '';
                                const detailNodes = Array.from(document.querySelectorAll('.synopsis, .description, .plot, #description, .text-secondary, .video-detail, [class*="detail"] p, [class*="summary"]'));
                                const bodyDesc = detailNodes.map(e => (e.innerText || e.textContent || '').trim()).filter(t => t.length >= 20).slice(0, 3).join(' ');
                                const fullDesc = (bodyDesc.length > descMeta.length ? bodyDesc : (descMeta + ' ' + bodyDesc)).trim().replace(/\s+/g, ' ');
                                const keywords = document.querySelector('meta[name="keywords"]')?.content?.trim() || '';
                                const tags = Array.from(document.querySelectorAll('a[href*="genre"], a[href*="tag"], .tag, .genre'))
                                                  .slice(0, 15).map(e => (e.innerText || '').trim()).filter(Boolean).join(', ');
                                return JSON.stringify({
                                    title: h1 || ogTitle || docTitle,
                                    docTitle: docTitle,
                                    description: fullDesc.slice(0, 600),
                                    tags: [keywords, tags].filter(Boolean).join(', ').slice(0, 240)
                                });
                            })();
                        """.trimIndent()

                        view?.evaluateJavascript(extractMetaJs) { rawJsonContext ->
                            if (metadataSession != aiEngine.currentSessionId()) return@evaluateJavascript
                            val parsedMeta = runCatching {
                                val decoded = org.json.JSONTokener(rawJsonContext ?: "").nextValue() as? String
                                decoded?.let { org.json.JSONObject(it) }
                            }.getOrNull()
                            val bestTitle = parsedMeta?.optString("title").orEmpty().ifBlank { view.title ?: "" }
                            val description = parsedMeta?.optString("description").orEmpty()
                            val tags = parsedMeta?.optString("tags").orEmpty()
                            FilmTitlePronounResolver.update(displayUrl, bestTitle, description, tags)
                            val fullTitleAndMeta = listOf(bestTitle, tags, description).filter { it.isNotBlank() }.joinToString(" | ")
                            HierarchyPronounResolver.updateVideoTitle(fullTitleAndMeta)
                            mainScope.launch {
                                aiEngine.onWebPageMetadataExtracted(bestTitle, tags, description, metadataSession)
                            }
                        }

                        }
                        view?.evaluateJavascript(CaptchaStealthAndSolver.getStealthAndAutoSolveScript(), null)
                        view?.evaluateJavascript(PopupAdPolicy.earlyStyleScript(), null)
                        view?.evaluateJavascript(PopupAdPolicy.cleanupScript(), null)
                        view?.evaluateJavascript(OrdinaryAutoTap.script(getSharedPreferences("livesub_prefs", Context.MODE_PRIVATE).getBoolean("ordinary_auto_tap", false)), null)
                        if (realtimeTranslationEnabled) view?.evaluateJavascript(WebAudioTapBridge.getInjectionScript(isSilentMode), null)
                    }
                }
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                updateNavButtons()
                if (isCloudflareChallenge(view, url)) {
                    android.util.Log.i("LiveSub_Net", "🛡️ [Cloudflare Guard] doUpdateVisitedHistory: Đang ở thử thách Cloudflare -> Bỏ qua.")
                    return
                }

                val displayUrl = if (url != null && url.contains(".translate.goog")) {
                    AdBlockAndCorsInterceptor.extractOriginalUrlFromTranslate(url)
                } else url
                if (displayUrl != null && (displayUrl.startsWith("http://") || displayUrl.startsWith("https://")) && !displayUrl.contains("livesub.local")) {
                    etUrl.setText(displayUrl)
                    resetForPage(displayUrl, force = isReload)
                    HierarchyPronounResolver.updatePageUrl(displayUrl)
                    view?.title?.let { pt ->
                        HierarchyPronounResolver.updateVideoTitle(pt)
                    }
                    if (realtimeTranslationEnabled) view?.evaluateJavascript(WebAudioTapBridge.getInjectionScript(isSilentMode), null)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (::pageProgressBar.isInitialized) {
                    pageProgressBar.progress = newProgress
                    if (newProgress in 1..99) {
                        pageProgressBar.visibility = View.VISIBLE
                    } else {
                        pageProgressBar.visibility = View.GONE
                    }
                }
                updateNavButtons()
            }
            override fun onReceivedTitle(view: WebView?, title: String?) {
                super.onReceivedTitle(view, title)
                if (!title.isNullOrBlank() && view?.url?.contains("livesub.local") != true) {
                    FilmTitlePronounResolver.update(view?.url.orEmpty(), title)
                    HierarchyPronounResolver.updateVideoTitle(title)
                }
            }

            override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message?): Boolean {
                val source = view ?: return false
                val sourceHost = Uri.parse(source.url.orEmpty()).host?.lowercase().orEmpty()
                val message = resultMsg
                if (!isUserGesture || !PopupAdPolicy.isTargetSite(sourceHost) ||
                    message == null || pendingUserGesturePopup != null) {
                    android.util.Log.i(
                        "LiveSub_Popup",
                        "gesture=" + isUserGesture + " source_host=" +
                            sourceHost.ifEmpty { "none" } + " result=blocked"
                    )
                    return false
                }
                val transport = message.obj as? WebView.WebViewTransport ?: return false
                val popup = WebView(this@MainActivity)
                pendingUserGesturePopup = popup
                popup.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    databaseEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    javaScriptCanOpenWindowsAutomatically = false
                    setSupportMultipleWindows(false)
                    userAgentString = source.settings.userAgentString
                }
                CookieManager.getInstance().setAcceptThirdPartyCookies(popup, true)
                popup.visibility = View.INVISIBLE
                popup.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                (source.parent as? ViewGroup)?.addView(popup, ViewGroup.LayoutParams(1, 1))
                var finished = false
                fun completePopup(target: Uri?) {
                    if (finished || target == null || target.toString() == "about:blank") return
                    finished = true
                    val targetHost = target.host?.lowercase().orEmpty()
                    val allowed = target.scheme in setOf("http", "https") &&
                        PopupAdPolicy.isTargetSite(targetHost) &&
                        !PopupAdPolicy.blockMainNavigation(
                            sourceHost, targetHost, target.path.orEmpty(), target.scheme.orEmpty()
                        )
                    android.util.Log.i(
                        "LiveSub_Popup",
                        "gesture=true target_host=" + targetHost.ifEmpty { "none" } +
                            " allowed=" + allowed
                    )
                    if (allowed && target.toString() != this@MainActivity.webView.url.orEmpty()) {
                        this@MainActivity.webView.post {
                            val currentHost = Uri.parse(this@MainActivity.webView.url.orEmpty())
                                .host?.lowercase().orEmpty()
                            if (!isFinishing && !isDestroyed && currentHost == sourceHost) {
                                this@MainActivity.webView.loadUrl(target.toString())
                            }
                        }
                    }
                    popup.post {
                        popup.stopLoading()
                        (popup.parent as? ViewGroup)?.removeView(popup)
                        popup.destroy()
                    }
                    if (pendingUserGesturePopup === popup) pendingUserGesturePopup = null
                }
                popup.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        view: WebView?,
                        request: WebResourceRequest
                    ): Boolean {
                        if (!request.isForMainFrame) return false
                        if (request.url.toString() == "about:blank") return false
                        completePopup(request.url)
                        return true
                    }

                    @Suppress("DEPRECATION")
                    override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                        val target = url?.let { Uri.parse(it) } ?: return true
                        if (target.toString() == "about:blank") return false
                        completePopup(target)
                        return true
                    }
                }
                transport.webView = popup
                message.sendToTarget()
                popup.postDelayed({
                    if (!finished) {
                        finished = true
                        android.util.Log.i(
                            "LiveSub_Popup",
                            "gesture=true target_host=none allowed=false"
                        )
                        popup.stopLoading()
                        (popup.parent as? ViewGroup)?.removeView(popup)
                        popup.destroy()
                        if (pendingUserGesturePopup === popup) pendingUserGesturePopup = null
                    }
                }, 8000L)
                return true
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customFullscreenView = view
                customViewCallback = callback

                fullscreenContainer.visibility = View.VISIBLE
                fullscreenContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                setImmersiveFullscreen(true)
                subtitleOverlayBox.bringToFront()
                subtitleOverlayBox.post {
                    lastSubtitlePlayer?.let { positionSubtitleInVideo(it) }
                }
            }

            override fun onHideCustomView() {
                fullscreenContainer.removeAllViews()
                fullscreenContainer.visibility = View.GONE
                customFullscreenView = null
                customViewCallback?.onCustomViewHidden()
                setImmersiveFullscreen(false)
                subtitleOverlayBox.post {
                    lastSubtitlePlayer?.let { positionSubtitleInVideo(it) }
                }
            }
        }
    }

    private fun loadWebUrl(rawInput: String) {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) return
        // about:blank is an explicit local WebView destination, not a search query.
        // This prevents an asynchronous Google result from replacing a diagnostic page.
        if (trimmed == "about:blank") {
            RuntimeQualityTrace.event("navigation_requested",reason="local_blank")
            webView.stopLoading()
            resetForPage("about:blank", force = true)
            if (::aiEngine.isInitialized) aiEngine.updatePreferredLanguage(false)
            etUrl.setText("")
            webView.loadUrl("about:blank")
            return
        }
        RuntimeQualityTrace.event("navigation_requested",reason="user_or_intent")
        val lower = trimmed.lowercase()
        val quickDomains = mapOf(
            "reddit" to "https://www.reddit.com",
            "youtube" to "https://m.youtube.com",
            "ytb" to "https://m.youtube.com",
            "bilibili" to "https://m.bilibili.com",
            "twitch" to "https://m.twitch.tv",
            "dailymotion" to "https://www.dailymotion.com",
            "bbc" to "https://www.bbc.com"
        )

        val finalUrl = when {
            quickDomains.containsKey(lower) -> quickDomains[lower]!!
            trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
            trimmed.contains(".") && !trimmed.contains(" ") -> "https://$trimmed"
            else -> "https://www.google.com/search?q=${Uri.encode(trimmed)}"
        }

        val uri = Uri.parse(finalUrl)
        val host = uri.host?.lowercase() ?: ""
        val actualLoadUrl = if (AdBlockAndCorsInterceptor.isUnblockEnabled &&
            AdBlockAndCorsInterceptor.isGeoblockedDomain(host) && !host.contains("translate.goog")
        ) {
            try {
                Toast.makeText(
                    this,
                    "🌐 Mở qua Google Translate (vượt chặn IP CloudFront)",
                    Toast.LENGTH_SHORT
                ).show()
            } catch (_: Exception) {}
            AdBlockAndCorsInterceptor.buildGoogleTranslateUrl(finalUrl)
        } else {
            finalUrl
        }

        etUrl.setText(finalUrl)
        resetForPage(finalUrl, force = true)
        HierarchyPronounResolver.updatePageUrl(finalUrl)
        if (::aiEngine.isInitialized) aiEngine.updatePreferredLanguage(HierarchyPronounResolver.isJapanesePreferredSite)
        webView.loadUrl(actualLoadUrl)
    }

    private fun loadHomeWelcomePage() {
        copyAssetVideoToFiles()
        etUrl.setText("")
        val html = """
            <!DOCTYPE html>
            <html>
            <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
            <style>
              * { box-sizing: border-box; margin: 0; padding: 0; }
              html, body {
                width: 100%;
                height: 100%;
                background-color: #0b0b0f;
                overflow: hidden;
                position: relative;
                user-select: none;
                -webkit-user-select: none;
              }
              /* Video nền mờ bọc xung quanh trích xuất trực tiếp từ video gốc */
              #liveSubBgVideo {
                position: absolute;
                top: -12%;
                left: -12%;
                width: 124%;
                height: 124%;
                object-fit: cover;
                filter: blur(45px) brightness(0.65) saturate(1.4);
                transform: scale(1.12);
                z-index: 1;
                pointer-events: none;
              }
              /* Lớp chuyển màu nhẹ tạo chiều sâu cho video chính */
              .vignette-overlay {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: radial-gradient(circle at center, rgba(0,0,0,0.1) 35%, rgba(0,0,0,0.7) 100%);
                z-index: 2;
                pointer-events: none;
              }
              /* Khung chứa video chính trung tâm */
              .player-box {
                position: relative;
                width: 100%;
                height: 100%;
                display: flex;
                justify-content: center;
                align-items: center;
                padding: 10px 14px;
                z-index: 3;
              }
              #liveSubSampleVideo {
                width: auto;
                height: auto;
                max-width: 92vw;
                max-height: 92vh;
                object-fit: contain;
                background: transparent !important;
                border-radius: 14px;
                box-shadow: 0 12px 48px rgba(0,0,0,0.9), 0 0 1px rgba(255,255,255,0.3);
                outline: none;
                cursor: pointer;
              }
              video::-webkit-media-controls,
              video::-webkit-media-controls-enclosure,
              video::-webkit-media-controls-panel {
                display: none !important;
                -webkit-appearance: none;
              }
            </style>
            </head>
            <body>
              <!-- Video nền mờ bao phủ toàn màn hình -->
              <video id="liveSubBgVideo" class="ambient-video" playsinline autoplay loop muted src="https://livesub.local/video.mp4"></video>
              <div class="vignette-overlay"></div>

              <!-- Video chính ở trung tâm -->
              <div class="player-box">
                <video id="liveSubSampleVideo" playsinline autoplay loop crossorigin="anonymous" src="https://livesub.local/video.mp4"></video>
              </div>

              <script>
                const v = document.getElementById('liveSubSampleVideo');
                const bg = document.getElementById('liveSubBgVideo');

                function syncBg() {
                  if (!v || !bg) return;
                  if (Math.abs(bg.currentTime - v.currentTime) > 0.3) {
                    bg.currentTime = v.currentTime;
                  }
                  if (v.paused && !bg.paused) bg.pause();
                  else if (!v.paused && bg.paused) bg.play().catch(() => {});
                }

                v.addEventListener('play', () => { bg.play().catch(() => {}); syncBg(); });
                v.addEventListener('pause', () => { bg.pause(); });
                v.addEventListener('seeking', syncBg);
                v.addEventListener('seeked', syncBg);
                v.addEventListener('timeupdate', () => {
                  if (Math.abs(bg.currentTime - v.currentTime) > 0.5) {
                    bg.currentTime = v.currentTime;
                  }
                });

                v.addEventListener('click', function() {
                  if (v.paused) {
                    v.play();
                    bg.play().catch(() => {});
                  } else {
                    v.pause();
                    bg.pause();
                  }
                });
              </script>
            </body>
            </html>
        """.trimIndent()
        webView.loadDataWithBaseURL("https://livesub.local", html, "text/html", "UTF-8", null)
        TimelineSubtitleCache.save(0, "LiveSub: Đã sẵn sàng dịch phụ đề trực tiếp...")
        TimelineSubtitleCache.save(5, "Nhấp đúp 2 bên màn hình để tua nhanh 5s ⏩")
        TimelineSubtitleCache.save(15, "Phụ đề nét viền đen sắc nét, chống chói trên mọi nền video")
        TimelineSubtitleCache.save(30, "Tự động nhận diện giọng nói & dịch tức thì 0ms")
        TimelineSubtitleCache.save(45, "Hỗ trợ vượt chặn CloudFront & chống quảng cáo tự động")
        mainScope.launch {
            delay(500)
            subtitlePacer.enqueueSubtitle("LiveSub: Đã kích hoạt phụ đề trực tiếp & tua 5s")
        }
    }

    private fun serveLocalSampleVideo(request: WebResourceRequest?): WebResourceResponse? {
        val videoFile = java.io.File(filesDir, "5c0706701ef1e4ffa98b4e495f99af57.mp4")
        if (!videoFile.exists() || videoFile.length() == 0L) {
            copyAssetVideoToFiles()
        }
        if (!videoFile.exists() || videoFile.length() == 0L) return null

        val fileLength = videoFile.length()
        val rangeHeader = request?.requestHeaders?.entries?.firstOrNull {
            it.key.equals("Range", ignoreCase = true)
        }?.value

        return try {
            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                val ranges = rangeHeader.substring(6).split("-")
                val start = ranges[0].toLongOrNull() ?: 0L
                val end = if (ranges.size > 1 && ranges[1].isNotEmpty()) ranges[1].toLong() else fileLength - 1
                val contentLength = end - start + 1

                val raf = java.io.RandomAccessFile(videoFile, "r")
                raf.seek(start)

                val stream = object : java.io.InputStream() {
                    private var remaining = contentLength
                    override fun read(): Int {
                        if (remaining <= 0) return -1
                        remaining--
                        return raf.read()
                    }
                    override fun read(b: ByteArray, off: Int, len: Int): Int {
                        if (remaining <= 0) return -1
                        val toRead = kotlin.math.min(len.toLong(), remaining).toInt()
                        val count = raf.read(b, off, toRead)
                        if (count > 0) remaining -= count
                        return count
                    }
                    override fun close() {
                        raf.close()
                    }
                }

                val headers = mutableMapOf(
                    "Accept-Ranges" to "bytes",
                    "Content-Range" to "bytes $start-$end/$fileLength",
                    "Content-Length" to contentLength.toString(),
                    "Content-Type" to "video/mp4",
                    "Access-Control-Allow-Origin" to "*",
                    "Access-Control-Allow-Methods" to "GET, OPTIONS",
                    "Access-Control-Allow-Headers" to "Range, Origin"
                )
                WebResourceResponse("video/mp4", null, 206, "Partial Content", headers, stream)
            } else {
                val stream = java.io.FileInputStream(videoFile)
                val headers = mutableMapOf(
                    "Accept-Ranges" to "bytes",
                    "Content-Length" to fileLength.toString(),
                    "Content-Type" to "video/mp4",
                    "Access-Control-Allow-Origin" to "*",
                    "Access-Control-Allow-Methods" to "GET, OPTIONS",
                    "Access-Control-Allow-Headers" to "Range, Origin"
                )
                WebResourceResponse("video/mp4", null, 200, "OK", headers, stream)
            }
        } catch (e: Exception) {
            e.printStackTrace()
            null
        }
    }

    private fun copyAssetVideoToFiles() {
        try {
            val targetFile = java.io.File(filesDir, "5c0706701ef1e4ffa98b4e495f99af57.mp4")
            if (targetFile.exists() && targetFile.length() > 0) return

            // 1. Thử lấy từ assets trong APK
            try {
                assets.open("5c0706701ef1e4ffa98b4e495f99af57.mp4").use { input ->
                    java.io.FileOutputStream(targetFile).use { output ->
                        input.copyTo(output)
                    }
                }
                if (targetFile.exists() && targetFile.length() > 0) return
            } catch (_: Exception) {}

            // 2. Thử lấy từ /sdcard/ nếu có
            val sdFile = java.io.File("/sdcard/5c0706701ef1e4ffa98b4e495f99af57.mp4")
            if (sdFile.exists() && sdFile.length() > 0) {
                sdFile.copyTo(targetFile, overwrite = true)
            }
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupDraggableSubtitleBox() {
        var dY = 0f

        // Forms of address are now inferred silently per verified speaker pair.
        // The user can still reposition subtitles; a tap never cycles relation modes.

        subtitleOverlayBox.setOnTouchListener { v, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    dY = v.y - event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    // Keep subtitles attached to the video while playback is visible.
                    // Manual dragging remains available when no player is detected.
                    if (!subtitleVideoAnchored) {
                        v.animate().y(event.rawY + dY).setDuration(0).start()
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    // Do not change role/pronouns or show a toast when tapped.
                    true
                }
                else -> false
            }
        }
    }

    private fun extractBaseDomain(host: String): String {
        val parts = host.removePrefix("www.").split(".")
        return if (parts.size >= 2) {
            "${parts[parts.size - 2]}.${parts.last()}"
        } else host
    }

    private fun performNativeTouchAt(cssX: Float, cssY: Float) {
        mainScope.launch {
            delay(400)
            val density = resources.displayMetrics.density
            val localX = cssX * density
            val localY = cssY * density

            val location = IntArray(2)
            webView.getLocationInWindow(location)
            val winX = location[0].toFloat() + localX
            val winY = location[1].toFloat() + localY

            val downTime = SystemClock.uptimeMillis()
            val downWeb = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, localX, localY, 0)
            webView.dispatchTouchEvent(downWeb)
            downWeb.recycle()

            val downWin = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_DOWN, winX, winY, 0)
            window.decorView.dispatchTouchEvent(downWin)
            downWin.recycle()

            delay(120)

            val upWeb = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, localX, localY, 0)
            webView.dispatchTouchEvent(upWeb)
            upWeb.recycle()

            val upWin = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP, winX, winY, 0)
            window.decorView.dispatchTouchEvent(upWin)
            upWin.recycle()

            android.util.Log.i("LiveSub_Touch", "👆 [NativeTouch] Đã gửi chạm phần cứng tại ($localX, $localY)")
        }
    }

    private fun triggerVideoSeek(deltaSeconds: Int) {
        android.util.Log.i("LiveSubSeek", "native_seek_request delta=" + deltaSeconds)

        // Flush ASR only after JavaScript confirms an actual media seek. Flushing
        // before evaluateJavascript used to reset the live session even on a miss.
        val jsSeek = """
            (function() {
                const delta = $deltaSeconds;
                try {
                    if (typeof window.seekLiveSubVideo === 'function') {
                        const result = window.seekLiveSubVideo(delta);
                        return typeof result === 'string' ? result : JSON.stringify(result);
                    }

                    const videos = Array.from(document.querySelectorAll('video'));
                    const visible = videos.filter(v => {
                        const r = v.getBoundingClientRect();
                        const st = window.getComputedStyle(v);
                        return r.width > 40 && r.height > 40 &&
                            st.display !== 'none' && st.visibility !== 'hidden' &&
                            Number(st.opacity || 1) > 0.01;
                    });
                    const playing = visible.filter(v => !v.paused && !v.ended);
                    const candidates = (playing.length ? playing : visible)
                        .sort((a, b) => {
                            const ar = a.getBoundingClientRect();
                            const br = b.getBoundingClientRect();
                            return (br.width * br.height) - (ar.width * ar.height);
                        });
                    const v = candidates[0];
                    if (v) {
                        const oldTime = Number(v.currentTime || 0);
                        const duration = Number.isFinite(v.duration) ? v.duration : Number.POSITIVE_INFINITY;
                        const nextTime = Math.max(0, Math.min(duration, oldTime + delta));
                        v.currentTime = nextTime;
                        const result = {ok:true, delta:delta, oldTime:oldTime, targetTime:nextTime,
                            paused:v.paused, source:'native_fallback', videoCount:videos.length};
                        if (window.AndroidAudioBridge && window.AndroidAudioBridge.onSeekResult)
                            window.AndroidAudioBridge.onSeekResult(delta, JSON.stringify(result));
                        if (window.AndroidAudioBridge && window.AndroidAudioBridge.onQuickSeek)
                            window.AndroidAudioBridge.onQuickSeek();
                        return JSON.stringify(result);
                    }

                    const frames = Array.from(document.querySelectorAll('iframe'));
                    frames.forEach(f => {
                        try { f.contentWindow.postMessage({type:'LIVESUB_SEEK', delta:delta}, '*'); } catch (_) {}
                    });
                    const result = {ok:frames.length > 0, forwardedFrames:frames.length, reason:'no_local_video'};
                    if (window.AndroidAudioBridge && window.AndroidAudioBridge.onSeekResult)
                        window.AndroidAudioBridge.onSeekResult(delta, JSON.stringify(result));
                    return JSON.stringify(result);
                } catch (error) {
                    const result = {ok:false, error:String(error)};
                    if (window.AndroidAudioBridge && window.AndroidAudioBridge.onSeekResult)
                        window.AndroidAudioBridge.onSeekResult(delta, JSON.stringify(result));
                    return JSON.stringify(result);
                }
            })();
        """.trimIndent()

        webView.evaluateJavascript(jsSeek) { result ->
            android.util.Log.i("LiveSubSeek", "javascript_result delta=" + deltaSeconds + " result=" + result)
        }
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (::seekGestureDetector.isInitialized) {
            seekGestureDetector.onTouchEvent(ev)
        }
        return super.dispatchTouchEvent(ev)
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        if (customFullscreenView != null || isWebCssFullscreen) {
            setImmersiveFullscreen(true)
        }
    }

    override fun onDestroy() {
        subtitlePacer.release()
        mainScope.cancel()
        AdBlockAndCorsInterceptor.disableProxyOverride()
        webView.destroy()
        if (::aiEngine.isInitialized) aiEngine.release()
        exportEngine?.first?.release()
        super.onDestroy()
    }
}
