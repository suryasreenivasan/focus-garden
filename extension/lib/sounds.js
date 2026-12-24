// Focus sounds. Every preset is generated live with the Web Audio API (see scripts/offscreen.js),
// so there are no audio files to download and nothing is streamed. "My music" plays files the
// user added themselves, which are stored only in this browser (lib/tracks.js).

export const SOUNDS = [
  { id: 'rain', name: 'Soft rain', tint: '#dcecff' },
  { id: 'ocean', name: 'Ocean waves', tint: '#d4f1f4' },
  { id: 'forest', name: 'Forest birds', tint: '#dff3d8' },
  { id: 'musicbox', name: 'Music box', tint: '#ffe3ea' },
  { id: 'fire', name: 'Campfire', tint: '#ffe6cf' },
  { id: 'hum', name: 'Cozy hum', tint: '#ece3f7' },
  { id: 'mine', name: 'My music', tint: '#fff1c9' },
];
export const SOUND_IDS = SOUNDS.map((s) => s.id);
export const soundById = (id) => SOUNDS.find((s) => s.id === id);

export const DEFAULT_MUSIC = {
  sound: 'rain', // last picked sound
  volume: 0.6, // 0..1
  withFocus: false, // start playing automatically when a focus session starts
  duringBreaks: false, // keep playing through breaks
};

/** Common sites people listen on, offered as one-click "allow during focus" suggestions. */
export const MUSIC_SITE_SUGGESTIONS = ['music.youtube.com', 'open.spotify.com', 'soundcloud.com', 'music.apple.com'];

const OUT = '#5a3f33';
const ICONS = {
  rain: `<path d="M12 5c-3 4.5-5 7.2-5 9.6a5 5 0 0 0 10 0C17 12.2 15 9.5 12 5Z" fill="#9ccff2"/>
    <path d="M5 4.5c-1 1.6-1.7 2.5-1.7 3.4a1.7 1.7 0 0 0 3.4 0c0-.9-.7-1.8-1.7-3.4ZM19 3c-1 1.6-1.7 2.5-1.7 3.4a1.7 1.7 0 0 0 3.4 0C20.7 5.5 20 4.6 19 3Z" fill="#c4e2f8"/>`,
  ocean: `<path d="M2 13c2.5 0 2.5-2.5 5-2.5S9.5 13 12 13s2.5-2.5 5-2.5 2.5 2.5 5 2.5v7H2Z" fill="#8fd6e0"/>
    <path d="M2 17c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2v3H2Z" fill="#5fbfd0"/>`,
  forest: `<path d="M12 2 6 11h3l-4 6h14l-4-6h3Z" fill="#7cc777"/><rect x="11" y="17" width="2" height="5" rx="1" fill="#a9785a"/>`,
  musicbox: `<path d="M9 17.5V5.5l11-2.5v12" fill="none" stroke="${OUT}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="6.5" cy="17.5" r="3" fill="#ff9fb8"/><circle cx="17.5" cy="15" r="3" fill="#ff9fb8"/>`,
  fire: `<path d="M12 3c1 3.5 5 5.2 5 10a5 5 0 0 1-10 0c0-2.5 1.4-3.6 2.4-5 .3 1.5 1 2.4 2 2.6C11 8.5 11 6 12 3Z" fill="#ffb067"/>
    <path d="M12 11c.6 1.6 2.3 2.4 2.3 4.3a2.3 2.3 0 0 1-4.6 0c0-1.5 1.5-2.3 2.3-4.3Z" fill="#ffe27a"/>
    <path d="M5 21l14-3M5 18l14 3" stroke="#a9785a" stroke-width="2" stroke-linecap="round"/>`,
  hum: `<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" fill="#c9b3f2"/>
    <circle cx="17" cy="5" r="1.1" fill="#ffe27a"/><circle cx="20.5" cy="9" r="0.8" fill="#ffe27a"/>`,
  mine: `<path d="M4 15a8 8 0 0 1 16 0" fill="none" stroke="${OUT}" stroke-width="2" stroke-linecap="round"/>
    <rect x="3" y="14" width="4.5" height="7" rx="2" fill="#ffd25e" stroke="${OUT}" stroke-width="1.5"/>
    <rect x="16.5" y="14" width="4.5" height="7" rx="2" fill="#ffd25e" stroke="${OUT}" stroke-width="1.5"/>`,
  off: `<path d="M4 9h4l5-4v14l-5-4H4Z" fill="#e6d5c6" stroke="${OUT}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M16 9l5 6M21 9l-5 6" stroke="${OUT}" stroke-width="2" stroke-linecap="round"/>`,
};

export function soundIcon(id) {
  return `<svg class="sound-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[id] || ICONS.off}</svg>`;
}
