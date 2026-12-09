import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Howl } from 'howler';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../environments/environment';

/**
 * Indian-accent voice settings used for ALL text-to-speech in the web app.
 * English is spoken with an Indian English (en-IN) voice, Tamil with a ta-IN voice,
 * at natural pitch and a slightly slow, clear speed for learners.
 * Change these numbers to tune the voice everywhere.
 */
export const INDIAN_VOICE = {
  rate: 0.7,
  pitch: 1.0,
};

/** Indian voices shipped by Edge/Windows (Neerja, Prabhat, Heera, Ravi, Pallavi, Valluvar),
 *  macOS/iOS (Veena, Rishi, Lekha) and Google/Android. Female voices are preferred. */
const INDIAN_FEMALE_VOICE_NAMES = ['neerja', 'heera', 'veena', 'pallavi', 'kalpana', 'lekha', 'swara', 'aarohi', 'ananya', 'female'];
const INDIAN_MALE_VOICE_NAMES = ['prabhat', 'ravi', 'rishi', 'valluvar', 'hemant', 'madhur', 'male'];

/** Maps any English locale (en-US, en-GB, en) to Indian English; other languages keep their Indian locale. */
export function toIndianLang(lang: string = 'en-IN'): string {
  const prefix = lang.split('-')[0].toLowerCase();
  return `${prefix}-IN`;
}

/** Picks the best Indian-accent voice for the language: en-IN / ta-IN, natural/neural and female first. */
export function pickIndianVoice(lang: string = 'en-IN'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const target = toIndianLang(lang).toLowerCase();
  const prefix = target.split('-')[0];
  const voices = window.speechSynthesis.getVoices();
  const isIndian = (v: SpeechSynthesisVoice) =>
    v.lang.toLowerCase().replace('_', '-') === target || /india/i.test(v.name);

  // Indian voices for this language first; any voice of the language only as a last resort.
  let matching = voices.filter(v => v.lang.toLowerCase().startsWith(prefix) && isIndian(v));
  if (matching.length === 0) matching = voices.filter(v => v.lang.toLowerCase().startsWith(prefix));
  if (matching.length === 0) return null;

  const score = (v: SpeechSynthesisVoice): number => {
    const name = v.name.toLowerCase();
    let s = 0;
    if (isIndian(v)) s += 200;
    if (name.includes('natural') || name.includes('neural')) s += 100;
    if (name.includes('online')) s += 50;
    if (name.includes('google')) s += 40;
    if (INDIAN_FEMALE_VOICE_NAMES.some(n => name.includes(n))) s += 30;
    if (INDIAN_MALE_VOICE_NAMES.some(n => name.includes(n))) s += 10;
    return s;
  };

  return matching.reduce((best, curr) => (score(curr) > score(best) ? curr : best), matching[0]);
}

/** Applies the Indian voice (en-IN / ta-IN voice, natural pitch, clear rate) to an utterance. */
export function applyIndianVoice(utterance: SpeechSynthesisUtterance, lang: string = 'en-IN', rate: number = INDIAN_VOICE.rate): void {
  utterance.lang = toIndianLang(lang);
  utterance.rate = rate;
  utterance.pitch = INDIAN_VOICE.pitch;
  const voice = pickIndianVoice(lang);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  }
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
  /** Call onError instead of using the device voice when ElevenLabs is not available. */
  noDeviceFallback?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class AudioService {
  private successSound: Howl;
  private errorSound: Howl;
  private currentPlayingAudio: HTMLAudioElement | null = null;

  private voices: SpeechSynthesisVoice[] = [];
  private speechTimeout: any = null;

  // ElevenLabs voice (via backend /api/tts). Falls back to the device voice on any failure.
  private http = inject(HttpClient);
  private ttsUrlCache = new Map<string, string>();
  private ttsUnavailable = false; // set when the server says TTS is not configured
  private speakSeq = 0;           // bumps on stop / new speech, so late replies are ignored

  constructor() {
    this.initVoices();

    // Initialize Howler instances
    this.successSound = new Howl({
      src: ['/assets/audio/success.mp3'],
      volume: 0.5,
      onloaderror: () => console.warn('Success audio file not found, fallback to synthesis.'),
      onplayerror: () => console.warn('Error playing success sound.')
    });

    this.errorSound = new Howl({
      src: ['/assets/audio/error.mp3'],
      volume: 0.5,
      onloaderror: () => console.warn('Error audio file not found, fallback to synthesis.'),
      onplayerror: () => console.warn('Error playing error sound.')
    });
  }

  private initVoices(): void {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      this.voices = window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        this.voices = window.speechSynthesis.getVoices();
      };
    }
  }

  getBestVoice(langPrefix: string = 'en'): SpeechSynthesisVoice | null {
    return pickIndianVoice(langPrefix);
  }

  playSuccess(speechText: string = "Super!") {
    this.stopAll();
    if (this.successSound.state() === 'loaded') {
      this.successSound.play();
    } else {
      this.synthesizeSuccess();
    }
    this.speak(speechText);
  }

  playSuccessSoundOnly() {
    this.stopAll();
    if (this.successSound.state() === 'loaded') {
      this.successSound.play();
    } else {
      this.synthesizeSuccess();
    }
  }

  playError(speechText: string = "Wrong!") {
    this.stopAll();
    if (this.errorSound.state() === 'loaded') {
      this.errorSound.play();
    } else {
      this.synthesizeError();
    }
    this.speak(speechText);
  }

  /**
   * Speaks text in the ElevenLabs child voice (generated once per sentence on the server).
   * If that is not available, uses the device's voice instead.
   */
  speak(text: string, options?: SpeakOptions) {
    this.stopAll();

    const cleanText = (text || '').trim();
    if (!cleanText) {
      options?.onEnd?.();
      return;
    }

    const seq = this.speakSeq;
    this.fetchTtsUrl(cleanText, options?.lang || 'en-US').then(url => {
      if (seq !== this.speakSeq) return; // stopped or replaced meanwhile
      const useDevice = () => options?.noDeviceFallback ? options.onError?.() : this.speakWithDevice(cleanText, options);
      if (!url) {
        useDevice();
        return;
      }

      const audio = new Audio(url);
      this.currentPlayingAudio = audio;
      let fellBack = false;
      const fallback = () => {
        if (fellBack || seq !== this.speakSeq) return;
        fellBack = true;
        this.currentPlayingAudio = null;
        useDevice();
      };
      audio.onplaying = () => options?.onStart?.();
      audio.onended = () => {
        if (this.currentPlayingAudio === audio) this.currentPlayingAudio = null;
        options?.onEnd?.();
      };
      audio.onerror = fallback;
      audio.play().catch(fallback);
    });
  }

  /** Server URL of the ElevenLabs MP3 for this text, or null to use the device voice. */
  private async fetchTtsUrl(text: string, lang: string): Promise<string | null> {
    if (this.ttsUnavailable) return null;
    const key = `${lang}|${text}`;
    const cached = this.ttsUrlCache.get(key);
    if (cached) return cached;

    try {
      const res = await firstValueFrom(
        this.http.post<{ url: string }>(`${environment.apiUrl}/tts`, { text, lang }).pipe(timeout(15000))
      );
      if (!res?.url) return null;
      this.ttsUrlCache.set(key, res.url);
      return res.url;
    } catch (err: any) {
      // 503 = not configured / out of credits: stop asking for this session
      if (err?.status === 503) this.ttsUnavailable = true;
      return null;
    }
  }

  /** Device (browser) voice, pitched up to sound like a child. */
  private speakWithDevice(cleanText: string, options?: SpeakOptions) {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      options?.onError?.();
      return;
    }

    // Small delay ensures Chrome cancel() completes cleanly before starting new utterance
    this.speechTimeout = setTimeout(() => {
      try {
        const utterance = new SpeechSynthesisUtterance(cleanText);
        const lang = options?.lang || 'en-IN';
        // Indian voice everywhere; a caller may ask for slower, never faster.
        applyIndianVoice(utterance, lang, Math.min(options?.rate ?? INDIAN_VOICE.rate, INDIAN_VOICE.rate));
        if (options?.pitch !== undefined) utterance.pitch = options.pitch;

        utterance.onstart = () => options?.onStart?.();
        utterance.onend = () => {
          if (options?.onEnd) options.onEnd();
        };

        utterance.onerror = (e) => {
          console.warn('SpeechSynthesis error:', e);
          if (options?.onError) options.onError();
        };

        window.speechSynthesis.speak(utterance);
      } catch (err) {
        console.warn('Speech failed:', err);
        if (options?.onError) options.onError();
      }
    }, 40);
  }

  speakWordWithSpelling(wordOrPhrase: string, onEnd?: () => void, onError?: () => void) {
    if (!wordOrPhrase || !wordOrPhrase.trim()) {
      if (onEnd) onEnd();
      return;
    }

    const clean = wordOrPhrase.trim();
    const words = clean.split(/\s+/);

    // If single word or short 2-word phrase, pronounce word, spell each letter clearly, then pronounce word again!
    if (words.length <= 2 && clean.length <= 16) {
      const letters = clean.replace(/[^a-zA-Z]/g, '').toUpperCase().split('');
      if (letters.length > 0) {
        // e.g. "celery. C, E, L, E, R, Y. celery."
        const spelledLetters = letters.join(', ');
        const speechText = `${clean}... ${spelledLetters}... ${clean}.`;
        this.speak(speechText, {
          rate: INDIAN_VOICE.rate * 0.92, // a little slower while spelling
          onEnd,
          onError
        });
        return;
      }
    }

    this.speak(clean, {
      onEnd,
      onError
    });
  }

  playAudioUrl(url: string, fallbackText?: string, onEnd?: () => void) {
    this.stopAll();

    this.currentPlayingAudio = new Audio(url);
    this.currentPlayingAudio.play().catch(err => {
      console.warn('Audio URL playback failed:', err);
      if (fallbackText) {
        this.speakWordWithSpelling(fallbackText, onEnd);
      } else if (onEnd) {
        onEnd();
      }
    });

    this.currentPlayingAudio.onended = () => {
      if (this.currentPlayingAudio?.src === url) {
        this.currentPlayingAudio = null;
      }
      if (onEnd) onEnd();
    };
  }

  stopAll() {
    this.speakSeq++; // drop any ElevenLabs reply still on its way
    if (this.speechTimeout) {
      clearTimeout(this.speechTimeout);
      this.speechTimeout = null;
    }
    if (this.currentPlayingAudio) {
      try {
        this.currentPlayingAudio.pause();
      } catch (e) {}
      this.currentPlayingAudio = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  // Fallback Audio Synthesizer (No MP3 required!)
  public synthesizeSuccess() {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(1046.50, ctx.currentTime + 0.1); // C6
      
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.5);
    } catch (e) {}
  }

  public synthesizeError() {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(100, ctx.currentTime + 0.3);
      
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.3);
    } catch (e) {}
  }

  // 🚗 CAR RACER: Authentic Engine Acceleration / Rev Sound
  public playCarEngineSound(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      // Engine fundamental (Sawtooth)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(80, now);
      osc1.frequency.exponentialRampToValueAtTime(260, now + 0.28);
      osc1.frequency.exponentialRampToValueAtTime(190, now + 0.45);

      // Sub-bass body rumble (Triangle)
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(50, now);
      osc2.frequency.exponentialRampToValueAtTime(130, now + 0.28);

      // Lowpass filter to give deep exhaust tone
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, now);
      filter.frequency.linearRampToValueAtTime(950, now + 0.25);
      filter.frequency.linearRampToValueAtTime(500, now + 0.45);

      // Volume envelope
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.45);
      osc2.stop(now + 0.45);
    } catch (e) {}
  }

  // 🗡️ FRUIT/WORD NINJA: Sharp Katana / Knife Blade Slice Swish Sound
  public playKnifeSliceSound(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      // Fast descending blade whistle (Sine/Triangle)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2600, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.12);

      // Metal slice filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, now);
      filter.frequency.exponentialRampToValueAtTime(600, now + 0.12);
      filter.Q.value = 3.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.35, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.12);
    } catch (e) {}
  }

  // 🐦 FLAPPY BIRD: Wing Flutter & Chirp Sound
  public playBirdFlapSound(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      // Wing stroke flutter
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(360, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(130, now + 0.14);

      // Soft air puff filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(700, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.14);
    } catch (e) {}
  }

  // 🎈 BALLOON POP: Crisp Elastic Burst / Pop Sound
  public playBalloonPopSound(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      // Fast snap burst
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(950, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.06);

      // Thump body
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(140, now);
      thump.frequency.exponentialRampToValueAtTime(45, now + 0.08);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      const thumpGain = ctx.createGain();
      thumpGain.gain.setValueAtTime(0.3, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      osc.connect(gain);
      thump.connect(thumpGain);
      gain.connect(ctx.destination);
      thumpGain.connect(ctx.destination);

      osc.start(now);
      thump.start(now);
      osc.stop(now + 0.07);
      thump.stop(now + 0.08);
    } catch (e) {}
  }

  // ✨ MCQ / QUIZ: Crisp Celebratory Ding & Chime Sound for Correct Answer
  public playMcqCorrectSound(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;

      // Sparkling 3-note harmonic arpeggio (C6, E6, G6)
      const notes = [
        { freq: 1046.50, delay: 0.00 }, // C6
        { freq: 1318.51, delay: 0.05 }, // E6
        { freq: 1567.98, delay: 0.11 }  // G6
      ];

      notes.forEach(({ freq, delay }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + delay);

        // Warm bell decay
        gain.gain.setValueAtTime(0.001, now + delay);
        gain.gain.linearRampToValueAtTime(0.25, now + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.42);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + delay);
        osc.stop(now + delay + 0.42);
      });
    } catch (e) {}
  }

  // ❌ Soft wrong answer buzz
  public playWrongAnswerSound(): void {
    this.synthesizeError();
  }
}
