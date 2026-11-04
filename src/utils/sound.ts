import confetti from 'canvas-confetti';

let audioCtx: AudioContext | null = null;
let stopTopicPlaybackFlag = false;
let mobileAudioUnlocked = false;
let sharedAudioElement: HTMLAudioElement | null = null;
let speechRequestId = 0;

// Keep strong references to active utterances so mobile Safari/Chrome GC never collects them mid-speech
const activeUtterances = new Set<SpeechSynthesisUtterance>();
let speechWatchdogTimer: ReturnType<typeof setTimeout> | null = null;

function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints !== undefined && navigator.maxTouchPoints > 1)
  );
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioElement) {
    sharedAudioElement = new Audio();
    sharedAudioElement.preload = 'auto';
    sharedAudioElement.setAttribute('playsinline', 'true');
    sharedAudioElement.setAttribute('webkit-playsinline', 'true');
    sharedAudioElement.setAttribute('referrerpolicy', 'no-referrer');
    try {
      (sharedAudioElement as HTMLAudioElement & { referrerPolicy?: string }).referrerPolicy = 'no-referrer';
    } catch {
      // Ignore
    }
  }
  return sharedAudioElement;
}

/**
 * Unlocks WebAudio, HTML5 Audio, and Web Speech API on mobile browsers (iOS Safari / Android Chrome).
 * Runs strictly once so it never collides with active speech or audio playback.
 */
export function unlockMobileAudio() {
  if (typeof window === 'undefined' || mobileAudioUnlocked) return;
  mobileAudioUnlocked = true;

  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }
  } catch {
    // Ignore
  }

  // Only prime sharedAudioElement if no speech request has started yet
  if (speechRequestId === 0) {
    try {
      const audioEl = getSharedAudioElement();
      if (audioEl) {
        audioEl.src =
          'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        audioEl.volume = 0.01;
        const playPromise = audioEl.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              if (speechRequestId === 0) {
                audioEl.pause();
                audioEl.currentTime = 0;
              }
              audioEl.volume = 1.0;
            })
            .catch(() => {
              audioEl.volume = 1.0;
            });
        }
      }
    } catch {
      // Ignore
    }
  }

  try {
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }
  } catch {
    // Ignore
  }
}

// Auto-register global interaction listeners so the very first tap on mobile unlocks audio
if (typeof window !== 'undefined') {
  const handleFirstInteraction = () => {
    unlockMobileAudio();
  };
  window.addEventListener('touchstart', handleFirstInteraction, { passive: true, once: true });
  window.addEventListener('touchend', handleFirstInteraction, { passive: true, once: true });
  window.addEventListener('click', handleFirstInteraction, { passive: true, once: true });

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    } catch {
      // Ignore
    }
  }
}

export function playSuccessTone() {
  // On mobile devices, skip WebAudio oscillator chime when speaking immediately after
  // so iOS/Android audio session doesn't mute or duck speechSynthesis
  if (isMobileDevice()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Pleasant major chord chime (C5 -> E5 -> G5)
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);

      gain.gain.setValueAtTime(0.12, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.3);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.32);
    });
  } catch {
    // Ignore audio context errors silently
  }
}

export function playErrorTone() {
  if (isMobileDevice()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.setValueAtTime(180, now + 0.12);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    // Ignore
  }
}

export function playMatchClick() {
  if (isMobileDevice()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, now);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.09);
  } catch {
    // Ignore
  }
}

export function playCelebrationFanfare() {
  try {
    const ctx = getAudioContext();
    if (ctx) {
      const now = ctx.currentTime;
      const notes = [440, 554.37, 659.25, 880]; // A4, C#5, E5, A5
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.1);

        gain.gain.setValueAtTime(0.18, now + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.45);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + idx * 0.1);
        osc.stop(now + idx * 0.1 + 0.46);
      });
    }
  } catch {
    // Ignore
  }

  confetti({
    particleCount: 80,
    spread: 70,
    origin: { y: 0.6 },
  });
}

/**
 * Formats an English vocabulary entry for natural speech synthesis.
 * e.g. "Put sth down" -> "Put something down"
 * e.g. "Football / Soccer" -> "Football, Soccer"
 * e.g. "Trainer(s)" -> "Trainers"
 * e.g. "Underground (UK) / Subway (US)" -> "Underground, Subway"
 * e.g. "Single (ticket)" -> "Single ticket"
 */
export function formatTextForSpeech(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(/\(s\)/gi, 's')
    .replace(/\(\s*(?:UK|US|BrE|AmE)\s*\)/gi, '')
    .replace(/\b(PE|IT)\s*\(([^)]+)\)/g, '$1, $2')
    .replace(/[()]/g, ' ')
    .replace(/\bsth\b/gi, 'something')
    .replace(/\bsb\b/gi, 'somebody')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/\.\.\./g, '')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

function getPreferredEnglishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  return (
    voices.find(v => /^en(-|_)(US|GB)/i.test(v.lang) && /Samantha|Daniel|Google|Natural|Alex|Siri/i.test(v.name)) ||
    voices.find(v => /^en(-|_)US/i.test(v.lang) && v.localService) ||
    voices.find(v => /^en(-|_)GB/i.test(v.lang) && v.localService) ||
    voices.find(v => /^en/i.test(v.lang) && v.localService) ||
    voices.find(v => /^en(-|_)US/i.test(v.lang)) ||
    voices.find(v => /^en/i.test(v.lang)) ||
    null
  );
}

/**
 * Fallback HTML5 Audio TTS player for mobile WebViews (Zalo, Messenger, iOS/Android browsers)
 * when native window.speechSynthesis is unavailable, cancelled by race conditions, or fails to start.
 */
function playFallbackAudioTts(cleanText: string, lang = 'en', onEnd?: () => void): boolean {
  try {
    const audioEl = getSharedAudioElement();
    if (!audioEl || !cleanText) {
      onEnd?.();
      return false;
    }

    const tl = lang.toLowerCase().startsWith('vi') ? 'vi' : 'en';
    const encoded = encodeURIComponent(cleanText);
    const url = `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=${tl}&dt=t&q=${encoded}`;

    audioEl.pause();
    audioEl.src = url;
    audioEl.volume = 1.0;
    audioEl.playbackRate = 1.0;

    audioEl.onended = () => {
      onEnd?.();
    };
    audioEl.onerror = () => {
      onEnd?.();
    };

    const playPromise = audioEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        onEnd?.();
      });
    }
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeaking() {
  stopTopicPlaybackFlag = true;
  speechRequestId++;
  if (speechWatchdogTimer) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  activeUtterances.clear();
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
  }
  try {
    if (sharedAudioElement && !sharedAudioElement.paused) {
      sharedAudioElement.pause();
    }
  } catch {
    // Ignore
  }
}

export function speakWord(text: string, lang = 'en-US', rate = 0.92) {
  if (typeof window === 'undefined') return;
  stopTopicPlaybackFlag = true;
  mobileAudioUnlocked = true;
  const myRequestId = ++speechRequestId;

  if (speechWatchdogTimer) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }

  // Stop any ongoing HTML5 fallback audio from a previous word
  if (sharedAudioElement && !sharedAudioElement.paused) {
    try {
      sharedAudioElement.pause();
    } catch {
      // Ignore
    }
  }

  const cleanText = formatTextForSpeech(text);
  if (!cleanText) return;

  // Record spoken word for diagnostics/testing
  try {
    const win = window as unknown as { __spokenWords?: string[] };
    if (Array.isArray(win.__spokenWords)) {
      win.__spokenWords.push(cleanText);
    }
  } catch {
    // Ignore
  }

  // If browser has no Web Speech API (e.g. certain mobile in-app browsers), use HTML5 Audio fallback
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    playFallbackAudioTts(cleanText, lang);
    return;
  }

  try {
    const synth = window.speechSynthesis;

    // Resume if paused (common iOS Safari quirk after backgrounding)
    if (synth.paused) {
      synth.resume();
    }

    // Cancel any previous ongoing utterance synchronously
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }

    // CRITICAL FOR MOBILE: Always create and speak the utterance synchronously inside the caller's
    // user gesture (NEVER wrap in setTimeout), otherwise iOS Safari / Android Chrome drops the utterance!
    const utterance = new SpeechSynthesisUtterance(cleanText);
    activeUtterances.add(utterance);

    const preferredVoice = getPreferredEnglishVoice();
    // On Android, setting non-local voice objects sometimes silences TTS; prefer localService or lang
    if (preferredVoice && lang.startsWith('en') && (!isMobileDevice() || preferredVoice.localService)) {
      utterance.voice = preferredVoice;
    }

    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    let hasStarted = false;
    let fallbackTriggered = false;

    const triggerFallbackIfStillCurrent = () => {
      if (fallbackTriggered || hasStarted || myRequestId !== speechRequestId) return;
      fallbackTriggered = true;
      activeUtterances.delete(utterance);
      if (speechWatchdogTimer) {
        clearTimeout(speechWatchdogTimer);
        speechWatchdogTimer = null;
      }
      playFallbackAudioTts(cleanText, lang);
    };

    utterance.onstart = () => {
      hasStarted = true;
      if (speechWatchdogTimer) {
        clearTimeout(speechWatchdogTimer);
        speechWatchdogTimer = null;
      }
    };

    utterance.onend = () => {
      activeUtterances.delete(utterance);
      if (speechWatchdogTimer) {
        clearTimeout(speechWatchdogTimer);
        speechWatchdogTimer = null;
      }
    };

    utterance.onerror = () => {
      activeUtterances.delete(utterance);
      if (speechWatchdogTimer) {
        clearTimeout(speechWatchdogTimer);
        speechWatchdogTimer = null;
      }
      // If this is STILL the active request (not superseded by a newer speakWord or stopSpeaking),
      // even if synth.cancel() from the previous word caused an async 'canceled'/'interrupted' error
      // on mobile, immediately play via HTML5 Audio TTS so the word is never skipped!
      triggerFallbackIfStillCurrent();
    };

    synth.speak(utterance);

    // Watchdog: if speechSynthesis gets stuck in queue or silently fails to fire onstart within 350ms,
    // cancel the stuck utterance and play the fallback HTML5 Audio stream so every word is read.
    speechWatchdogTimer = setTimeout(() => {
      if (!hasStarted && myRequestId === speechRequestId) {
        try {
          synth.cancel();
        } catch {
          // Ignore
        }
        triggerFallbackIfStillCurrent();
      }
    }, 350);
  } catch {
    playFallbackAudioTts(cleanText, lang);
  }
}

/**
 * Sequentially reads a list of words aloud with a short pause between words.
 */
export function speakWordSequence(
  items: Array<{ id: string; word: string }>,
  onWordStart?: (id: string, index: number) => void,
  onComplete?: () => void
) {
  if (typeof window === 'undefined' || items.length === 0) {
    onComplete?.();
    return;
  }

  unlockMobileAudio();
  stopSpeaking();
  stopTopicPlaybackFlag = false;

  let currentIdx = 0;

  const speakNext = () => {
    if (stopTopicPlaybackFlag || currentIdx >= items.length) {
      onComplete?.();
      return;
    }

    const currentItem = items[currentIdx];
    onWordStart?.(currentItem.id, currentIdx);
    const cleanText = formatTextForSpeech(currentItem.word);

    const advanceNext = () => {
      if (stopTopicPlaybackFlag) {
        onComplete?.();
        return;
      }
      currentIdx++;
      setTimeout(speakNext, 650);
    };

    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      playFallbackAudioTts(cleanText, 'en-US', advanceNext);
      return;
    }

    try {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      if (synth.speaking || synth.pending) synth.cancel();

      const utterance = new SpeechSynthesisUtterance(cleanText);
      activeUtterances.add(utterance);

      const preferredVoice = getPreferredEnglishVoice();
      if (preferredVoice && (!isMobileDevice() || preferredVoice.localService)) {
        utterance.voice = preferredVoice;
      }
      utterance.lang = 'en-US';
      utterance.rate = 0.88;
      utterance.volume = 1.0;

      let started = false;
      let fallbackUsed = false;

      utterance.onstart = () => {
        started = true;
      };

      utterance.onend = () => {
        activeUtterances.delete(utterance);
        if (!fallbackUsed) advanceNext();
      };

      utterance.onerror = () => {
        activeUtterances.delete(utterance);
        if (!started && !stopTopicPlaybackFlag && !fallbackUsed) {
          fallbackUsed = true;
          playFallbackAudioTts(cleanText, 'en-US', advanceNext);
        } else if (!fallbackUsed) {
          advanceNext();
        }
      };

      synth.speak(utterance);

      setTimeout(() => {
        if (!started && !stopTopicPlaybackFlag && !fallbackUsed) {
          fallbackUsed = true;
          activeUtterances.delete(utterance);
          try {
            synth.cancel();
          } catch {
            // Ignore
          }
          playFallbackAudioTts(cleanText, 'en-US', advanceNext);
        }
      }, 400);
    } catch {
      playFallbackAudioTts(cleanText, 'en-US', advanceNext);
    }
  };

  speakNext();
}
