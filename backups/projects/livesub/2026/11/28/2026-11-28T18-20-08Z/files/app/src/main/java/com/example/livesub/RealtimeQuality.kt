package com.example.livesub

import android.content.res.AssetManager
import android.util.Log
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import java.util.concurrent.atomic.AtomicLong

/** A completed segment is emitted by the actual Silero ONNX VAD, not by RMS. */
internal data class SpeechGateDecision(val speechActive: Boolean, val segmentEnded: Boolean)

/** Use the VAD shipped with the app; the caller retains pre-roll and overlap audio. */
internal class SileroSpeechGate(assetManager: AssetManager) {
    private val lock = Any()
    private val spectralFilter = SpectralVadFilter()
    private var vad: Vad? = Vad(
        assetManager = assetManager,
        config = VadModelConfig(
            sileroVadModelConfig = SileroVadModelConfig(
                model = "model/silero_vad.onnx",
                threshold = 0.35f,
                minSilenceDuration = 0.36f,
                minSpeechDuration = 0.10f,
                windowSize = 512,
                maxSpeechDuration = 8.0f
            ),
            sampleRate = 16000,
            numThreads = 1
        )
    )

    init {
        Log.i("LiveSubVAD", "Silero ONNX VAD initialized")
    }

    fun evaluate(pcm: FloatArray): SpeechGateDecision? = synchronized(lock) {
        val detector = vad ?: return@synchronized null
        try {
            val filtered = spectralFilter.process(pcm)
            if (filtered.isNotEmpty()) detector.acceptWaveform(filtered)
            val active = detector.isSpeechDetected()
            var completed = false
            while (!detector.empty()) {
                // The recognizer uses its own overlap-preserving PCM buffer.
                detector.front()
                detector.pop()
                completed = true
            }
            SpeechGateDecision(active, completed)
        } catch (e: Exception) {
            Log.e("LiveSubVAD", "VAD unavailable: fallback to energy gate", e)
            try { detector.release() } catch (_: Exception) {}
            vad = null
            null
        }
    }

    fun reset() = synchronized(lock) { spectralFilter.reset(); try { vad?.reset() } catch (_: Exception) {} }
    fun release() = synchronized(lock) {
        try { vad?.release() } catch (_: Exception) {}
        vad = null
    }
}

data class SubtitleStamp(
    val sessionId: Long,
    val utteranceId: Long,
    val startMs: Long,
    val endMs: Long,
    val decodedAtMs: Long = 0L,
    val capturedAtMs: Long = 0L
)

internal data class TimedAudioChunk(val pcm: FloatArray, val stamp: SubtitleStamp)

data class TimedSubtitleResult(
    val stamp: SubtitleStamp,
    val sourceText: String,
    val vietnameseText: String,
    val provisional: Boolean,
    val isContinuation: Boolean,
    val isSubordinateOrFemale: Boolean
)

/** Low-overhead counters, no dialogue/audio persisted without an explicit evaluation run. */
internal object LiveSubMetrics {
    val decodedChunks = AtomicLong()
    val pcmReceivedSamples = AtomicLong()
    val neuralSpeechSamples = AtomicLong()
    val rescueSpeechSamples = AtomicLong()
    val pcmDiscardedSamples = AtomicLong()
    val vadSegments = AtomicLong()
    val asrEmpty = AtomicLong()
    val recognizedUtterances = AtomicLong()
    val provisionalTranslations = AtomicLong()
    val finalTranslations = AtomicLong()
    val staleResults = AtomicLong()
    val enqueueFailures = AtomicLong()
    val audioOverflow = AtomicLong()
    val translationOverflow = AtomicLong()
    val asrRecoveryAttempts = AtomicLong()
    val asrRecoveryWithText = AtomicLong()
    val asrRecoveryWithoutText = AtomicLong()
    val asrRetrySkipped = AtomicLong()
    val translationRejectedCandidates = AtomicLong()
    val translationWarnings = AtomicLong()
    val semanticRiskFinal = AtomicLong()
    val translationNoResult = AtomicLong()
    val displayedUtterances = AtomicLong()
    val translationFallbackAttempts = AtomicLong()
    val translationFallbackWithText = AtomicLong()
    val translationFallbackWithoutText = AtomicLong()

    // "withText" is an operational recovery, never a quality/accuracy percentage.
    fun operationalAsrRecoveryRate(): Double? {
        val attempts = asrRecoveryAttempts.get()
        return if (attempts == 0L) null else asrRecoveryWithText.get().toDouble() / attempts
    }
    fun operationalTranslationRecoveryRate(): Double? {
        val attempts = translationFallbackAttempts.get()
        return if (attempts == 0L) null else translationFallbackWithText.get().toDouble() / attempts
    }

    fun summary(): String =
        "decoded=" + decodedChunks.get() +
        " pcmReceivedSamples=" + pcmReceivedSamples.get() +
        " neuralSpeechSamples=" + neuralSpeechSamples.get() +
        " rescueSpeechSamples=" + rescueSpeechSamples.get() +
        " vadEnded=" + vadSegments.get() +
        " pcmDiscardedSamples=" + pcmDiscardedSamples.get() +
        " asrEmpty=" + asrEmpty.get() +
        " recognized=" + recognizedUtterances.get() +
        " provisional=" + provisionalTranslations.get() +
        " final=" + finalTranslations.get() +
        " stale=" + staleResults.get() +
        " queueFailures=" + enqueueFailures.get() +
        " audioOverflow=" + audioOverflow.get() +
        " translationOverflow=" + translationOverflow.get() +
        " asrRetry=" + asrRecoveryAttempts.get() +
        " asrRetryWithText=" + asrRecoveryWithText.get() +
        " asrRetryNoText=" + asrRecoveryWithoutText.get() +
        " asrRetrySkipped=" + asrRetrySkipped.get() +
        " translationRejected=" + translationRejectedCandidates.get() +
        " translationWarnings=" + translationWarnings.get() +
        " semanticRiskFinal=" + semanticRiskFinal.get() +
        " translationNoResult=" + translationNoResult.get() +
        " displayed=" + displayedUtterances.get() +
        " fallbackAttempts=" + translationFallbackAttempts.get() +
        " fallbackWithText=" + translationFallbackWithText.get() +
        " fallbackNoText=" + translationFallbackWithoutText.get()
}
