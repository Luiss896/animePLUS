import type { EasterEgg } from "@/shared/easter-eggs";

/**
 * The music of the scenes, composed for this app and played by the browser note by
 * note: no recording is shipped. The person can replace it with a song of their own.
 */
type SceneMusic = (context: BaseAudioContext, output: AudioNode, start: number) => void;

const NOTE_STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "F#4" to hertz. */
function hertz(name: string): number {
  const [, letter, accidental, octave] = /^([A-G])([#b]?)(\d)$/.exec(name) ?? [];
  if (!letter) throw new Error(`Not a note: ${name}`);
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  return 440 * 2 ** ((NOTE_STEPS[letter] + shift - 9) / 12 + Number(octave) - 4);
}

/** A room for the instruments: noise that fades away, used as an echo. */
function createRoom(
  context: BaseAudioContext,
  output: AudioNode,
  seconds: number,
  amount: number
): AudioNode {
  const length = Math.floor(context.sampleRate * seconds);
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
  }
  const input = context.createGain();
  const echo = context.createConvolver();
  const wet = context.createGain();
  echo.buffer = impulse;
  wet.gain.value = amount;
  input.connect(output);
  input.connect(echo).connect(wet).connect(output);
  return input;
}

interface Tone {
  at: number;
  length: number;
  level: number;
  attack?: number;
  type?: OscillatorType;
  detune?: number;
}

/** One oscillator that rises, then fades until the end of its length. */
function tone(
  context: BaseAudioContext,
  output: AudioNode,
  frequency: number,
  { at, length, level, attack = 0.005, type = "sine", detune = 0 }: Tone
): OscillatorNode {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  oscillator.detune.value = detune;
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(level, at + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0005, at + length);
  oscillator.connect(envelope).connect(output);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
  return oscillator;
}

/** A string that is struck or plucked: high partials die first. */
function string(
  context: BaseAudioContext,
  output: AudioNode,
  note: string,
  at: number,
  level: number,
  length = 1.8
): void {
  const base = hertz(note);
  [1, 0.42, 0.2, 0.08].forEach((share, i) => {
    tone(context, output, base * (i + 1) * (1 + 0.0004 * i * i), {
      at,
      length: length / (1 + i * 0.7),
      level: level * share,
      type: i === 0 ? "triangle" : "sine",
    });
  });
}

/** Held notes with a soft start, several slightly out of tune oscillators each. */
function strings(
  context: BaseAudioContext,
  output: AudioNode,
  notes: string[],
  at: number,
  length: number,
  level: number,
  brightness: number
): void {
  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(brightness * 0.4, at);
  filter.frequency.linearRampToValueAtTime(brightness, at + length * 0.6);
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(level, at + Math.min(0.5, length * 0.35));
  envelope.gain.setValueAtTime(level, at + length * 0.75);
  envelope.gain.linearRampToValueAtTime(0, at + length + 0.35);
  filter.connect(envelope).connect(output);
  for (const note of notes) {
    for (const detune of [-8, 0, 9]) {
      const oscillator = context.createOscillator();
      oscillator.type = "sawtooth";
      oscillator.frequency.value = hertz(note);
      oscillator.detune.value = detune;
      oscillator.connect(filter);
      oscillator.start(at);
      oscillator.stop(at + length + 0.4);
    }
  }
}

/** A wooden flute: nearly a pure tone, with the vibrato arriving late. */
function flute(
  context: BaseAudioContext,
  output: AudioNode,
  note: string,
  at: number,
  length: number,
  level: number
): void {
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(level, at + 0.07);
  envelope.gain.setValueAtTime(level, at + Math.max(0.08, length - 0.1));
  envelope.gain.linearRampToValueAtTime(0, at + length + 0.06);
  envelope.connect(output);

  const vibrato = context.createOscillator();
  const depth = context.createGain();
  vibrato.frequency.value = 5.2;
  depth.gain.setValueAtTime(0, at);
  depth.gain.linearRampToValueAtTime(14, at + Math.min(0.6, length));
  vibrato.connect(depth);
  vibrato.start(at);
  vibrato.stop(at + length + 0.1);

  [1, 0.22, 0.09].forEach((share, i) => {
    const oscillator = context.createOscillator();
    const part = context.createGain();
    oscillator.frequency.value = hertz(note) * (i + 1);
    part.gain.value = share;
    depth.connect(oscillator.detune);
    oscillator.connect(part).connect(envelope);
    oscillator.start(at);
    oscillator.stop(at + length + 0.1);
  });
}

function noise(
  context: BaseAudioContext,
  output: AudioNode,
  {
    at,
    length,
    level,
    from,
    to = from,
    rising = false,
  }: {
    at: number;
    length: number;
    level: number;
    /** Hertz of the filter at the start and at the end. */
    from: number;
    to?: number;
    rising?: boolean;
  }
): void {
  const buffer = context.createBuffer(
    1,
    Math.ceil(context.sampleRate * length),
    context.sampleRate
  );
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const envelope = context.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.Q.value = 0.8;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  envelope.gain.setValueAtTime(rising ? 0.0005 : level, at);
  envelope.gain.exponentialRampToValueAtTime(rising ? level : 0.0005, at + length);
  source.connect(filter).connect(envelope).connect(output);
  source.start(at);
}

function kick(context: BaseAudioContext, output: AudioNode, at: number, level: number): void {
  const drum = tone(context, output, 130, { at, length: 0.34, level });
  drum.frequency.setValueAtTime(130, at);
  drum.frequency.exponentialRampToValueAtTime(42, at + 0.12);
}

/** A slow waltz for harp and flute, while the field grows. */
const fieldOfFlowers: SceneMusic = (context, output, start) => {
  const room = createRoom(context, output, 2.4, 0.5);
  const beat = 0.476;
  const bars = [
    ["D3", "A3", "D4", "F#4", "A4", "F#4"],
    ["B2", "F#3", "B3", "D4", "F#4", "D4"],
    ["G2", "D3", "G3", "B3", "D4", "B3"],
    ["A2", "E3", "A3", "C#4", "E4", "C#4"],
    ["G2", "D3", "B3", "D4", "G4", "B4"],
    ["D3", "A3", "D4", "F#4", "A4", "D5"],
  ];
  bars.forEach((notes, bar) => {
    notes.forEach((note, i) => {
      const at = start + (bar * 3 + i / 2) * beat;
      string(context, room, note, at, i === 0 ? 0.2 : 0.12, 2);
    });
  });

  const melody: Array<[note: string, beat: number, beats: number]> = [
    ["A4", 2, 1],
    ["D5", 3, 1.5],
    ["C#5", 4.5, 0.5],
    ["B4", 5, 1],
    ["D5", 6, 1],
    ["G5", 7, 1.5],
    ["F#5", 8.5, 0.5],
    ["E5", 9, 2],
    ["C#5", 11, 0.5],
    ["E5", 11.5, 0.5],
    ["G5", 12, 1],
    ["F#5", 13, 0.5],
    ["E5", 13.5, 0.5],
    ["B4", 14, 1],
    ["D5", 15, 2.8],
  ];
  for (const [note, at, beats] of melody) {
    flute(context, room, note, start + at * beat, beats * beat, 0.13);
  }
  strings(context, room, ["D4", "G4"], start + 12 * beat, 1.3, 0.018, 1500);
  strings(context, room, ["D4", "F#4", "A4"], start + 15 * beat, 1.6, 0.02, 1500);
};

/** A machine that starts: each tube locks with a click, then the beat drops. */
const worldLine: SceneMusic = (context, output, start) => {
  const room = createRoom(context, output, 1.4, 0.25);
  // Half of the time between two tubes, so that the digits stop in time.
  const step = 0.115;
  const locked = 2.94;

  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 5;
  filter.frequency.setValueAtTime(260, start);
  filter.frequency.exponentialRampToValueAtTime(3200, start + locked);
  filter.frequency.setValueAtTime(4200, start + locked);
  filter.connect(room);

  const chords = [
    { from: 0, notes: ["A3", "E4", "A4", "B4", "C5", "B4", "A4", "E4"], bass: "A1" },
    { from: locked, notes: ["F3", "C4", "F4", "A4", "E5", "A4", "F4", "C4"], bass: "F1" },
    {
      from: locked + step * 8,
      notes: ["G3", "D4", "G4", "B4", "D5", "B4", "G4", "D4"],
      bass: "G1",
    },
    {
      from: locked + step * 16,
      notes: ["A3", "E4", "A4", "C5", "E5", "C5", "A4", "E4"],
      bass: "A1",
    },
  ];
  const steps = Math.floor(6.4 / step);
  // Counted back from the lock, which has to fall exactly on a step.
  const first = locked % step;
  for (let i = 0; i < steps; i++) {
    const time = first + i * step;
    const chord = [...chords].reverse().find(({ from }) => time >= from - 0.01) ?? chords[0];
    const position = Math.round((time - chord.from) / step);
    const note = chord.notes[((position % 8) + 8) % 8];
    tone(context, filter, hertz(note), {
      at: start + time,
      length: 0.2,
      level: 0.13,
      type: "sawtooth",
    });
    if (time >= locked - 0.01) {
      const beat = Math.round((time - locked) / step);
      tone(context, output, hertz(chord.bass) * 2, {
        at: start + time,
        length: 0.13,
        level: beat % 4 === 0 ? 0.05 : 0.15,
        type: "triangle",
      });
      if (beat % 4 === 0) kick(context, output, start + time, 0.5);
      if (beat % 4 === 2) {
        noise(context, output, { at: start + time, length: 0.06, level: 0.16, from: 8500 });
      }
      if (beat % 8 === 4) {
        noise(context, room, { at: start + time, length: 0.17, level: 0.3, from: 1900 });
      }
    }
  }

  // The tubes that lock, higher and higher.
  for (let i = 0; i < 8; i++) {
    const at = start + 1.1 + i * 0.23;
    noise(context, output, { at, length: 0.035, level: 0.35, from: 3000 });
    tone(context, room, 880 * 2 ** (i / 12), { at, length: 0.16, level: 0.05 });
  }
  noise(context, output, {
    at: start + 1.2,
    length: locked - 1.2,
    level: 0.13,
    from: 400,
    to: 7000,
    rising: true,
  });
  strings(context, room, ["F3", "A3", "C4", "E4"], start + locked, step * 8, 0.03, 2600);
  strings(context, room, ["G3", "B3", "D4"], start + locked + step * 8, step * 8, 0.034, 2800);
  strings(context, room, ["A3", "C4", "E4", "A4"], start + locked + step * 16, 1.5, 0.036, 3200);
};

/** Two lines on a piano, one falling and one climbing, that end up on the same note. */
const oneWingEach: SceneMusic = (context, output, start) => {
  const room = createRoom(context, output, 2.6, 0.55);
  const meet = 2.7;
  const leave = 4.6;

  const falling = ["Ab5", "Eb5", "F5", "C5", "Db5", "Bb4", "C5", "Ab4"];
  const climbing = ["Db3", "Eb3", "F3", "Gb3", "Ab3", "Bb3", "C4", "F4"];
  const gap = meet / falling.length;
  falling.forEach((note, i) => string(context, room, note, start + i * gap, 0.14, 1.7));
  climbing.forEach((note, i) => string(context, room, note, start + (i + 0.5) * gap, 0.13, 1.7));

  const chords: Array<[at: number, length: number, notes: string[], bass: string]> = [
    [meet, 0.95, ["Gb3", "Bb3", "Db4", "F4"], "Gb2"],
    [meet + 0.95, 0.95, ["Ab3", "C4", "Eb4", "Gb4"], "Ab2"],
    [leave, 1.05, ["Bb3", "Db4", "F4", "Ab4"], "Bb2"],
    [leave + 1.05, 1.35, ["Db4", "F4", "Ab4", "Eb5"], "Db2"],
  ];
  for (const [at, length, notes, bass] of chords) {
    strings(context, room, notes, start + at, length, 0.036, 2600);
    string(context, room, bass, start + at, 0.3, 2.4);
    notes.forEach((note, i) => string(context, room, note, start + at + i * 0.018, 0.09, 1.6));
  }
  kick(context, room, start + meet, 0.35);

  const melody: Array<[note: string, at: number]> = [
    ["Ab4", meet],
    ["F5", meet + 0.24],
    ["Eb5", meet + 0.71],
    ["Db5", meet + 0.95],
    ["C5", meet + 1.18],
    ["Eb5", meet + 1.42],
    ["F5", leave],
    ["Ab5", leave + 0.35],
    ["Bb5", leave + 0.7],
    ["Ab5", leave + 1.05],
    ["Db6", leave + 1.4],
  ];
  for (const [note, at] of melody) string(context, room, note, start + at, 0.19, 2);
};

export const SCENE_MUSIC: Record<EasterEgg, SceneMusic> = {
  frieren: fieldOfFlowers,
  "steins-gate": worldLine,
  "zero-two": oneWingEach,
};
