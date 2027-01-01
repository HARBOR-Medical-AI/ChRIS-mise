/**
 * @file The frame's sounds: the LCARS cues each press plays, the AUDIO pill that mutes them (kept for the next visit), and the sounds the panels play of their own.
 *
 * Key components:
 * - `sound_play`: one cue, unless the operator muted the frame.
 * - `audioPill_wire`, `panelSounds_wire`: the AUDIO pill, and the panels' own cues.
 *
 * Typical usage:
 * ```ts
 * sound_play('audio3');
 * ```
 *
 * Dependencies: the page's `<audio>` elements and its local storage.
 *
 * @module
 */
import { element_require } from '../frame/dom.js';
import { synthVoice } from '../lcars/synth.js';

/** The localStorage key remembering the operator's audio choice. */
export const AUDIO_STORAGE_KEY: string = 'argus-audio';

/** The recorded beeps' volume; a deployment's files are mastered hot. */
export const AUDIO_VOLUME: number = 0.4;

/** Whether the panel beeps are muted; the audio pill owns this, and they are until it is pressed. */
export let audioMuted: boolean = true;

/** The frame's four beeps: the audio element, the file the porter may override, and the synthesized cue otherwise. */
export const FRAME_SOUNDS: Readonly<Record<string, { file: string; cue: string }>> = {
  audio1: { file: 'press', cue: 'press' },
  audio2: { file: 'arrive', cue: 'ack' },
  audio3: { file: 'retreat', cue: 'close' },
  audio4: { file: 'refuse', cue: 'deny' },
};

/** The sounds the deployment keeps as recordings (the porter's `sounds/index.json`), by bare name; empty when it keeps none. */
export const recordedSounds: Set<string> = new Set<string>();

/**
 * Asks the porter which sounds it serves as recordings; without a porter, or a sounds folder, the answer is none.
 *
 * @example
 * ```ts
 * recordedSounds_learn();
 * ```
 */
export function recordedSounds_learn(): void {
  void fetch('sounds/index.json')
    .then((response: Response): Promise<unknown> => (response.ok ? response.json() : Promise.resolve(null)))
    .then((listed: unknown): void => {
      const files: unknown = typeof listed === 'object' && listed !== null ? (listed as { files?: unknown }).files : undefined;
      if (!Array.isArray(files)) return;
      for (const file of files) if (typeof file === 'string') recordedSounds.add(file.replace(/\.[a-z0-9]+$/, ''));
    })
    .catch((): void => undefined);
}

/**
 * Plays one of the page's LCARS beeps: the deployment's recording when it keeps one, else the page's own voice, synthesized.
 * The audio pill can mute the whole voice.
 *
 * @param audioId - The id of the audio element to play.
 *
 * @example
 * ```ts
 * sound: sound_play,
 * ```
 */
export function sound_play(audioId: string): void {
  if (audioMuted) {
    return;
  }
  const sound: { file: string; cue: string } | undefined = FRAME_SOUNDS[audioId];
  if (sound !== undefined && !recordedSounds.has(sound.file)) {
    synthVoice.cue_play(sound.cue);
    return;
  }
  const audio: HTMLElement | null = document.getElementById(audioId);
  if (audio instanceof HTMLAudioElement) {
    audio.currentTime = 0;
    audio.volume = AUDIO_VOLUME;
    void audio.play().catch((): void => undefined);
  }
}

/**
 * Wires the audio pill: green means the panel voice is live, red means
 * muted, as a browser that never chose is. The choice persists per browser.
 *
 * @example
 * ```ts
 * audioPill_wire();
 * ```
 */
export function audioPill_wire(): void {
  const pill: HTMLElement = element_require('audio-pill');
  try {
    audioMuted = window.localStorage.getItem(AUDIO_STORAGE_KEY) !== 'on';
  } catch {
    audioMuted = true;
  }
  const paint: () => void = (): void => {
    pill.classList.toggle('audio-off', audioMuted);
    synthVoice.muted_set(audioMuted);
  };
  paint();
  recordedSounds_learn();
  pill.addEventListener('click', (): void => {
    audioMuted = !audioMuted;
    try {
      window.localStorage.setItem(AUDIO_STORAGE_KEY, audioMuted ? 'off' : 'on');
    } catch {
      // A browser without storage still gets the session-long choice.
    }
    paint();
    // Unmuting speaks; muting is, fittingly, silent.
    sound_play('audio2');
  });
}

/**
 * Wires the LCARS panel beeps: every frame button clicks with the theme's
 * voice, live or inert alike.
 *
 * @example
 * ```ts
 * panelSounds_wire();
 * ```
 */
export function panelSounds_wire(): void {
  for (const button of document.querySelectorAll('.left-frame button, .left-frame-top button')) {
    button.addEventListener('click', (): void => sound_play('audio2'));
  }
}
