import {
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  DOCUMENT,
  DestroyRef,
  type ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import {
  type AttemptRecord,
  type CameraInfo,
  type GyroTrack,
  MIRRORS,
  type Mirror,
  type Quat,
  VIEWER_DEFAULT,
  type VideoClip,
  type VideoSegment,
  type ViewerChoice,
  clipHostMs,
  gyroTrack,
  isMirror,
  orientationAt,
  parseFrames,
  parseGyro,
  referenceAt,
  shownOrientation,
  viewerChoice,
} from '@cubetrace/core';
import { attemptFolder } from '@cubetrace/storage';

import { BROWSER_GLOBALS } from '../device/browser-globals';
import { ATTEMPT_FILES } from '../session/attempt-files';
import { DiagnosticsService } from '../diagnostics/diagnostics-service';
import { SettingsService } from '../settings/settings-service';
import { cameraNames } from '../shared/camera-name';
import { downloadBlob, downloadJson } from '../shared/download';
import { errorMessage } from '../shared/error-message';
import { formatBytes } from '../shared/format-bytes';
import { ClipCube, type Orbit, cubePlayerOf } from './clip-cube';
import {
  type ClipTiming,
  SETTLE_MS,
  type TimedClip,
  catchUpRate,
  clipRate,
  clipTiming,
  clipsExtent,
  fastestClip,
  needsSeek,
  nominalTiming,
  placeAt,
  stepFrom,
} from './clip-sync';
import { ClipSound, soundDelayMs, tooEarlyWords } from './clip-sound';
import { ClipViewing } from './clip-viewing';
import { TWISTY_LOADER } from './twisty-loader';

/** A move as the viewer lists it: its time into the segment's extent. */
export interface ClipMove {
  readonly m: string;
  /** From the extent's start (`Extent.fromMs`), in seconds: where the pictures show it. */
  readonly seconds: number;
  readonly hostMs: number;
}

/**
 * The moves of `record` in `segment`, timed from the world's instant `fromMs` on the host clock, the
 * start of the segment's extent. The cameras' lags are in the tiles' own times (`placeAt`), so that
 * every picture shows a move at the move's own time.
 */
export function clipMoves(
  record: AttemptRecord,
  segment: VideoSegment,
  fromMs: number,
): ClipMove[] {
  return record.moves
    .filter((move) => move.phase === segment)
    .map((move) => ({
      m: move.m,
      seconds: (move.hostMs - fromMs) / 1000,
      hostMs: move.hostMs,
    }));
}

/** The move shown at the world's instant `worldMs`: the last one made by then; −1 before the first. */
export function moveAt(moves: readonly ClipMove[], worldMs: number): number {
  let at = -1;
  for (const [index, move] of moves.entries()) {
    if (move.hostMs > worldMs) {
      break;
    }
    at = index;
  }
  return at;
}

/**
 * `clips` in the order of the session's cameras (`session.json`'s `cameras`): the host's own first,
 * the phones after; a camera the session does not list goes with the host's, after them, in the
 * record's order.
 */
export function inCameraOrder(
  clips: readonly VideoClip[],
  cameras: readonly CameraInfo[],
): VideoClip[] {
  const rank = (clip: VideoClip): number => {
    const at = cameras.findIndex((camera) => camera.label === clip.camera);
    return at < 0 ? cameras.length : at + (cameras[at].local ? 0 : cameras.length + 1);
  };
  return [...clips].sort((a, b) => rank(a) - rank(b));
}

/** The speeds the clips play at. */
export const SPEEDS = [0.25, 0.5, 1] as const;

/**
 * How long the master clock follows the videos when they begin to play, in ms, before it leads them:
 * they begin some tens of ms after they are asked to, in fits, and a clock that ran ahead of them
 * would have each one seeked at every start.
 */
const START_MS = 300;

/** What was read of a clip: its MP4 behind an object URL, and when its frames come. */
interface ClipFile {
  readonly url: string | null;
  /** The frames file's; null when it could not be read. */
  readonly timing: ClipTiming | null;
  readonly error: string | null;
  /** The video element knows the clip's length and size. */
  readonly loaded: boolean;
}

const NOT_READ: ClipFile = { url: null, timing: null, error: null, loaded: false };

/** A clip of the segment, as a tile of the grid shows it. */
interface ClipTile extends TimedClip, Omit<ClipFile, 'timing'> {
  /** Deleted from this device once uploaded (T3.3). */
  readonly cloud: boolean;
  /** "1920×1080 · 29.9 fps": the size, and the rate its frames file says. */
  readonly picture: string;
  /** The file, its frames, its size and its codecs. */
  readonly details: string;
  /** Its sound is too early to be played with its picture (T6.2): "sound 2.3 s early"; or null. */
  readonly early: string | null;
}

function clipDetails(clip: VideoClip): string {
  const audio = clip.audio === null ? 'no audio' : clip.audio;
  const late = clip.truncatedStart
    ? ' It begins later than asked: its start was older than the 90 s kept in memory.'
    : '';
  return `${clip.file}: ${String(clip.frames)} frames, ${formatBytes(clip.bytes)}, ${clip.codec}, ${audio}.${late}`;
}

/** The name a downloaded file of an attempt gets: `cubetrace-session-<id>-attempt-0001-<name>`. */
export function attemptFileName(record: AttemptRecord, name: string): string {
  return `cubetrace-session-${record.session}-attempt-${attemptFolder(record.index)}-${name}`;
}

/** How the viewer stands with the attempt's gyroscope file. */
export type OrientationState = 'none' | 'reading' | 'ready' | 'failed';

/**
 * cubing.js's catch-up animation takes 500 ms over the tempo scale: 5 makes a turn complete in
 * about 100 ms, within the frames that follow the move in the picture.
 */
export const CUBE_TEMPO_SCALE = 5;

/**
 * The player's camera distance (T3.10): cubing.js's default, 6, shows the 3x3x3 (a cube of side 1)
 * at under half the canvas's height; 5 shows it a fifth larger, and its space diagonal (0.87 from the
 * centre) still fits the camera's 20° of vertical field (0.88 at 5), so that no tilt clips a corner.
 */
export const CUBE_CAMERA_DISTANCE = 5;

/** The step of the view's presets, in degrees: a quarter turn around or over the cube. */
export const VIEW_STEP = 90;

/** How the mirrors read in the viewer's select. */
export const MIRROR_TEXT: Readonly<Record<Mirror, string>> = {
  none: 'none',
  'left-right': 'left–right',
  'up-down': 'up–down',
  'front-back': 'front–back',
  all: 'all',
};

/** The line of help under the viewer's controls (docs/PLAN.md T3.10). */
export const VIEW_HELP =
  'Pause where the cube is square to the camera and press Re-zero; if tilts go the other way, ' +
  'choose a mirror; turn the view for a camera behind or beside the cube.';

/**
 * The 3D cube's canvas is as wide as the video and about half as tall: its aspect ratio is twice the
 * clip's (`--cube-aspect`), within 1 and 4; this is a 16:9 clip's, used without a clip.
 */
export const CUBE_ASPECT_DEFAULT = 3.556;

/**
 * The clips of an attempt (docs/PLAN.md, T2.4), in a modal dialog the solve list's clip badge opens,
 * every camera's at once (T6.1): two buttons choose the segment, the solve or the scramble, and its
 * clips play in a grid, a tile per camera in the session's order, each read from the origin private
 * file system behind an object URL that goes with the segment or the dialog. A clip deleted from the
 * device once uploaded (`local` false, T3.3) is a tile that says it is in the cloud, one that cannot
 * be read says why in its tile, and the others play. "Download" gives the clips' MP4s and frames
 * files of the whole attempt, its gyro file when it has one (T3.7) and its record, attempt.json.
 *
 * The grid plays the attempt's clock, not a video's: one instant of the world on the host clock,
 * `W`, which advances with `performance.now()` times the speed while it plays, on every animation
 * frame, and each tile's video is played along and seeked when it is not where `W` puts it
 * (`clip-sync.ts`; the camera's lag, `syncResidualMs`, is in there). `W` is kept as `time`, the
 * seconds into the extent of the segment's clips. The transport under the grid plays and pauses,
 * scrubs, steps by a frame, sets the speed and chooses whose sound is heard; Space, `,` and `.` do
 * the same while no control has the focus, which the dialog itself takes when it opens and a click on
 * a button leaves there. Next to the grid, the attempt's moves of the segment by their time into the
 * extent, the one the pictures show highlighted (a click on a move goes to it).
 *
 * Under the grid, a 3D cube follows `W` (T3.8, T3.10): cubing.js's `<twisty-player>`, which turns
 * with the segment's moves as the pictures pass them (the next move animated, the state rebuilt
 * after a seek or when several moves passed in one frame, `ClipCube`) from the segment's starting
 * state (the scramble as the setup alg for the solve, solved for the scramble, whose moves include a
 * mis-scramble's corrections), and tilts as the real cube did when the attempt has a gyro file
 * (`gyro.json`, docs/DATA-MODEL.md §11): the samples around `W`, slerped, relative to the sample at
 * the extent's start by default, so that the cube starts upright and then moves as the hands moved it
 * ("Re-zero" takes the sample at the current time as the reference; "Raw" shows the samples as they
 * are, their yaw arbitrary), carried into cubing.js's frame (core's `orientation.ts`). Without a gyro
 * file (an older attempt, a cube without a gyroscope) the cube still turns, and a line says the
 * orientation is not recorded; a file that cannot be read is said in that line. Nothing runs once the
 * dialog closes.
 *
 * The cube is seen straight on by default (T3.10, issue #55): the player's camera level with it and
 * in front (latitude 0, longitude 0, where cubing.js looks from above and to the right), so that an
 * upright cube is drawn upright and a tilt to the right shows to the right. Under the cube, the view
 * is changed by presets (Turn ◀ ▶, 90° of longitude; Tilt ▲ ▼, 90° of latitude, within ±90°; Behind,
 * longitude 180°; Reset view) or by dragging the cube with the mouse or a finger (cubing.js's own
 * drag input, whose orbit the viewer reads back), and a mirror (none, left–right, up–down,
 * front–back, all) reflects the orientation shown, for a camera behind or beside the cube, or a cube
 * whose gyroscope's axes differ. The view and the mirror are kept per camera label (the first
 * tile's, the host's camera) in Settings and, signed in, in the account (`users/{uid}.viewer`,
 * ViewerSyncService), so that the next clips of that camera open as they were left; "Re-zero" and
 * "Raw" are per segment shown, not kept.
 */
@Component({
  selector: 'app-clip-viewer',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: { '(document:keydown)': 'onKeydown($event)' },
  template: `
    <dialog
      #dialog
      tabindex="-1"
      [class.wide]="tiles().length > 1"
      aria-labelledby="clip-viewer-title"
      data-testid="clip-viewer"
      (mousedown)="keepFocus($event)"
      (close)="viewing.close()"
    >
      <div class="head">
        <h2 id="clip-viewer-title">Attempt {{ attempt().index }}</h2>
        <button type="button" class="close" aria-label="Close" title="Close" (click)="close()">
          ×
        </button>
      </div>
      <div class="segments" role="group" aria-label="Segment">
        @for (option of segments; track option) {
          <button
            type="button"
            data-testid="clip-segment"
            [attr.data-segment]="option"
            [attr.aria-pressed]="option === segment()"
            [disabled]="!hasClips(option)"
            [title]="hasClips(option) ? '' : 'The attempt has no clip of its ' + option"
            (click)="choose(option)"
          >
            {{ option === 'solve' ? 'Solve' : 'Scramble' }}
          </button>
        }
      </div>
      <div class="body">
        <div class="player">
          <div class="grid" [class.several]="tiles().length > 1" data-testid="clip-grid">
            @for (tile of tiles(); track tile.clip.file) {
              <figure data-testid="clip-tile" [attr.data-camera]="tile.clip.camera">
                @if (tile.cloud) {
                  <p class="cloud" data-testid="clip-cloud">
                    In the cloud: this clip was deleted from this device once its upload was
                    confirmed (Settings → Uploads). Its frame times and the attempt's record are
                    still here.
                  </p>
                } @else if (tile.error) {
                  <p class="error" role="alert" data-testid="clip-error">{{ tile.error }}</p>
                } @else if (tile.url) {
                  <video
                    #video
                    data-testid="clip-video"
                    [attr.data-file]="tile.clip.file"
                    [attr.data-state]="tile.loaded ? 'loaded' : 'loading'"
                    [src]="tile.url"
                    [muted]="mutedNow(tile)"
                    preload="auto"
                    playsinline
                    title="Double-click for the whole screen"
                    (loadedmetadata)="onLoaded(tile.clip.file)"
                    (error)="onUnplayable(tile.clip.file, video)"
                    (dblclick)="toggleFullscreen(video)"
                  ></video>
                } @else {
                  <p class="muted">Reading the clip…</p>
                }
                <figcaption class="muted" data-testid="clip-facts" [title]="tile.details">
                  <span data-testid="clip-tile-camera">{{ nameOf(tile.clip.camera) }}</span>
                  · {{ tile.picture }}
                  @if (tile.clip.truncatedStart) {
                    <span class="late" data-testid="clip-tile-late">· late</span>
                  }
                  @if (tile.early; as words) {
                    <span
                      class="late"
                      data-testid="clip-tile-sound"
                      title="Too early to be heard with the picture: it is not played"
                      >· {{ words }}</span
                    >
                  }
                </figcaption>
              </figure>
            }
          </div>
          @if (cubeShown()) {
            <div class="transport" role="group" aria-label="Playback" data-testid="clip-transport">
              <button
                type="button"
                class="play"
                data-testid="clip-play"
                [title]="(playing() ? 'Pause' : 'Play') + ' (Space)'"
                [disabled]="!ready()"
                (click)="toggle()"
              >
                {{ playing() ? 'Pause' : 'Play' }}
              </button>
              <button
                type="button"
                data-testid="clip-step-back"
                aria-label="A frame back"
                title="A frame back (,)"
                [disabled]="!ready()"
                (click)="step(-1)"
              >
                ◀
              </button>
              <button
                type="button"
                data-testid="clip-step-forward"
                aria-label="A frame forward"
                title="A frame forward (.)"
                [disabled]="!ready()"
                (click)="step(1)"
              >
                ▶
              </button>
              <input
                #scrub
                type="range"
                data-testid="clip-scrub"
                aria-label="Time"
                min="0"
                step="any"
                [max]="duration()"
                [value]="time()"
                [disabled]="!ready()"
                (input)="seek(scrub.valueAsNumber)"
                (pointerup)="focusDialog()"
              />
              <span class="time" data-testid="clip-time">
                {{ time().toFixed(2) }} / {{ duration().toFixed(2) }} s
              </span>
              <span class="speeds" role="group" aria-label="Speed">
                @for (option of speeds; track option) {
                  <button
                    type="button"
                    data-testid="clip-speed"
                    [attr.data-speed]="option"
                    [attr.aria-pressed]="option === speed()"
                    (click)="setSpeed(option)"
                  >
                    {{ option }}×
                  </button>
                }
              </span>
              <label>
                Sound:
                <select #soundBox data-testid="clip-sound" (change)="setSound(soundBox.value)">
                  <option value="" [selected]="sound() === null">none</option>
                  @for (clip of audible(); track clip.file) {
                    <option [value]="clip.camera" [selected]="clip.camera === sound()">
                      {{ nameOf(clip.camera) }}
                    </option>
                  }
                </select>
              </label>
            </div>
          }
          @if (cubeShown()) {
            <div class="cube" data-testid="clip-cube" [style.--cube-aspect]="cubeAspect()">
              @if (pictureError(); as error) {
                <p class="error" data-testid="clip-cube-error">No 3D cube: {{ error }}</p>
              } @else {
                <twisty-player
                  #cube
                  data-testid="clip-cube-player"
                  puzzle="3x3x3"
                  visualization="3D"
                  background="none"
                  control-panel="none"
                  hint-facelets="none"
                  experimental-drag-input="auto"
                  camera-latitude="0"
                  camera-longitude="0"
                  camera-latitude-limit="90"
                  [attr.camera-distance]="cameraDistance"
                  [attr.tempo-scale]="tempoScale"
                  title="Drag the cube to turn the view"
                  aria-hidden="true"
                ></twisty-player>
                <div class="view-controls" role="group" aria-label="View">
                  <button
                    type="button"
                    data-testid="clip-turn-left"
                    title="See the cube from 90° further to the left"
                    (click)="turn(-viewStep)"
                  >
                    Turn ◀
                  </button>
                  <button
                    type="button"
                    data-testid="clip-turn-right"
                    title="See the cube from 90° further to the right"
                    (click)="turn(viewStep)"
                  >
                    Turn ▶
                  </button>
                  <button
                    type="button"
                    data-testid="clip-tilt-up"
                    title="See the cube from 90° higher"
                    (click)="tilt(viewStep)"
                  >
                    Tilt ▲
                  </button>
                  <button
                    type="button"
                    data-testid="clip-tilt-down"
                    title="See the cube from 90° lower"
                    (click)="tilt(-viewStep)"
                  >
                    Tilt ▼
                  </button>
                  <button
                    type="button"
                    data-testid="clip-behind"
                    title="See the cube from behind"
                    (click)="behind()"
                  >
                    Behind
                  </button>
                  <button
                    type="button"
                    data-testid="clip-reset-view"
                    title="See the cube from the front, level"
                    (click)="resetView()"
                  >
                    Reset view
                  </button>
                  <label>
                    Mirror:
                    <select
                      #mirrorBox
                      data-testid="clip-mirror"
                      title="Reflect the orientation shown"
                      (change)="setMirror(mirrorBox.value)"
                    >
                      @for (option of mirrors; track option) {
                        <option [value]="option" [selected]="option === mirror()">
                          {{ mirrorText[option] }}
                        </option>
                      }
                    </select>
                  </label>
                </div>
              }
              <p
                class="orientation"
                [class.error]="orientationState() === 'failed'"
                data-testid="clip-orientation"
              >
                {{ orientationText() }}
              </p>
              @if (orientationState() === 'ready') {
                <div class="orientation-controls">
                  <button
                    type="button"
                    data-testid="clip-rezero"
                    title="Take the orientation at this moment as upright"
                    [disabled]="raw()"
                    (click)="rezero()"
                  >
                    Re-zero
                  </button>
                  <label>
                    <input
                      #rawBox
                      type="checkbox"
                      data-testid="clip-raw"
                      [checked]="raw()"
                      (change)="setRaw(rawBox.checked)"
                    />
                    Raw
                  </label>
                </div>
              }
              @if (!pictureError()) {
                <p class="help" data-testid="clip-view-help">
                  {{ viewHelp }} The view and the mirror are kept for {{ nameOf(camera() ?? '') }},
                  the first picture's camera.
                </p>
              }
            </div>
          }
        </div>
        <ol class="moves" #list data-testid="clip-moves" aria-label="The moves, by their time">
          @for (move of moves(); track $index) {
            <li [class.current]="$index === current()" data-testid="clip-move">
              <button
                type="button"
                [attr.aria-label]="move.m + ' at ' + move.seconds.toFixed(2) + ' s'"
                [attr.aria-current]="$index === current() ? 'true' : null"
                (click)="seek(move.seconds)"
              >
                <span class="t">{{ move.seconds.toFixed(2) }} s</span>
                <span class="m">{{ move.m }}</span>
              </button>
            </li>
          } @empty {
            <li class="muted">No move in this segment.</li>
          }
        </ol>
      </div>
      <div class="actions">
        <button
          type="button"
          data-testid="clip-download"
          [disabled]="downloading()"
          (click)="download()"
        >
          Download
        </button>
        <span class="muted">{{ downloadText() }}</span>
      </div>
      @if (downloadError(); as error) {
        <p class="error" role="alert" data-testid="clip-download-error">{{ error }}</p>
      }
    </dialog>
  `,
  styles: `
    @use '../../styles/layout';

    dialog {
      width: min(56rem, calc(100vw - 2 * var(--gutter)));
      max-height: calc(100dvh - 2 * var(--gutter));
      padding: var(--space-4) var(--space-5) var(--space-5);
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--surface);
      color: var(--text);
      /* It holds the focus while no control does, for the keys: nothing to show. */
      outline: none;

      &.wide {
        width: min(84rem, calc(100vw - 2 * var(--gutter)));
      }

      &::backdrop {
        background: rgb(0 0 0 / 60%);
      }
    }

    p {
      margin: 0;
    }

    .head {
      display: flex;
      gap: var(--space-3);
      align-items: center;
      justify-content: space-between;

      h2 {
        margin: 0;
      }
    }

    .close {
      padding: 0 var(--space-2);
      border-color: transparent;
      background: transparent;
      font-size: 1.5rem;
      line-height: 1.25;
    }

    .segments,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
      margin: var(--space-3) 0;
    }

    .segments button[aria-pressed='true'],
    .speeds button[aria-pressed='true'] {
      border-color: var(--accent);
      color: var(--accent);
    }

    /* On a laptop the player's column (the grid, its transport, the 3D cube under them and its
       controls) and the moves beside it; on a phone they stack in that order. */
    .body {
      display: grid;
      gap: var(--space-3);

      @media (min-width: 40rem) {
        grid-template-columns: minmax(0, 3fr) minmax(9rem, 1fr);
      }
    }

    .player {
      display: grid;
      gap: var(--space-2);
      align-content: start;
    }

    /* A tile per camera: under one another on a phone, two to a row on a laptop; a clip alone takes
       the width. */
    .grid {
      display: grid;
      gap: var(--space-2);

      &.several {
        @include layout.from(layout.$two-columns) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        video {
          max-height: 28vh;
        }
      }
    }

    figure {
      display: grid;
      gap: var(--space-1);
      align-content: start;
      min-width: 0;
      margin: 0;
    }

    figcaption {
      font-size: 0.8125rem;
    }

    video {
      width: 100%;
      max-height: 45vh;
      border-radius: var(--radius);
      background: #000;

      &:fullscreen {
        max-height: none;
        border-radius: 0;
      }
    }

    .transport {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
      font-size: 0.8125rem;

      button,
      select {
        font-size: inherit;
      }

      input {
        flex: 1 1 12rem;
        min-width: 0;
      }

      label,
      .speeds {
        display: inline-flex;
        gap: var(--space-1);
        align-items: center;
      }

      /* "Pause" is wider than "Play": the bar does not move with it. */
      .play {
        min-width: 4.5rem;
      }
    }

    .time {
      font-family: var(--font-mono);
      font-variant-numeric: tabular-nums;
    }

    .cube {
      display: grid;
      gap: var(--space-2);
      align-content: start;
    }

    /* As wide as the grid and half that over the first clip's aspect ratio tall: twice the clip's aspect ratio (--cube-aspect) on
       a laptop, 2:1 on a phone; the player's own size (384 × 256 px) is overridden. A finger on it
       drags the cube rather than scrolling the dialog. */
    twisty-player {
      width: 100%;
      max-height: 30vh;
      aspect-ratio: 2 / 1;
      height: auto;
      touch-action: none;

      @media (min-width: 40rem) {
        aspect-ratio: var(--cube-aspect, 3.556);
      }
    }

    .orientation,
    .orientation-controls,
    .view-controls,
    .help {
      color: var(--text-muted);
      font-size: 0.8125rem;
    }

    .view-controls,
    .orientation-controls {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-3);
      align-items: center;

      label {
        display: inline-flex;
        gap: var(--space-1);
        align-items: center;
      }

      button,
      select {
        font-size: 0.8125rem;
      }
    }

    .moves {
      max-height: 60vh;
      margin: 0;
      padding: 0;
      overflow-y: auto;
      list-style: none;
      font-family: var(--font-mono);
      font-size: 0.8125rem;

      button {
        display: flex;
        gap: var(--space-2);
        width: 100%;
        padding: 0 var(--space-2);
        border: 0;
        border-radius: 0.25rem;
        background: transparent;
        color: inherit;
        text-align: start;
      }

      .current button {
        background: var(--accent);
        color: var(--on-accent);
      }
    }

    .t {
      min-width: 5.5ch;
      color: var(--text-muted);
      text-align: end;
    }

    .current .t {
      color: inherit;
    }

    .muted {
      color: var(--text-muted);
    }

    .error {
      color: var(--danger);
    }

    .late {
      color: var(--warn);
    }

    .cloud {
      padding: var(--space-4);
      border: 1px dashed var(--line);
      border-radius: var(--radius);
      color: var(--text-muted);
    }
  `,
})
export class ClipViewer {
  /** The attempt, with its clips (`video`). */
  readonly attempt = input.required<AttemptRecord>();
  /**
   * Its session's cameras (`session.json`'s `cameras`), which name each clip's camera with the
   * phone's model where its record keeps one (T5.6: "phone-rear-2 · moto g60"); none: the labels.
   */
  readonly cameras = input<readonly CameraInfo[]>([]);
  /** Closed with the dialog (the Close button, Esc). */
  protected readonly viewing = inject(ClipViewing);
  protected readonly tempoScale = CUBE_TEMPO_SCALE;
  protected readonly cameraDistance = CUBE_CAMERA_DISTANCE;
  protected readonly viewStep = VIEW_STEP;
  protected readonly viewHelp = VIEW_HELP;
  protected readonly mirrors = MIRRORS;
  protected readonly mirrorText = MIRROR_TEXT;

  private readonly globals = inject(BROWSER_GLOBALS);
  private readonly document = inject(DOCUMENT);
  private readonly files = inject(ATTEMPT_FILES);
  private readonly diagnostics = inject(DiagnosticsService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly videos = viewChildren<ElementRef<HTMLVideoElement>>('video');
  private readonly cubeElement = viewChild<ElementRef<HTMLElement>>('cube');

  protected readonly segments: readonly VideoSegment[] = ['scramble', 'solve'];
  protected readonly speeds = SPEEDS;
  /** The segment chosen; the solve until another is. */
  private readonly chosen = signal<VideoSegment>('solve');
  /** The segment shown: the one chosen when it has a clip, else the other. */
  protected readonly segment = computed<VideoSegment>(() => {
    const chosen = this.chosen();
    return this.hasClips(chosen) ? chosen : chosen === 'solve' ? 'scramble' : 'solve';
  });
  /** The segment's clips, one per camera, in the session's order of cameras. */
  private readonly clips = computed(() => {
    const segment = this.segment();
    return inCameraOrder(
      this.attempt().video.filter((clip) => clip.segment === segment),
      this.cameras(),
    );
  });
  /** The session's cameras' names by label (T5.6): a phone's with its model. */
  private readonly names = computed(() => cameraNames(this.cameras()));
  /** A camera as its tile names it: "phone-rear-2 · moto g60", or its label (T5.6). */
  protected nameOf(camera: string): string {
    return this.names().get(camera) ?? camera;
  }
  /** What was read of the clips, by their file. */
  private readonly read = signal<ReadonlyMap<string, ClipFile>>(new Map());
  protected readonly tiles = computed<ClipTile[]>(() => {
    const read = this.read();
    return this.clips().map((clip) => {
      const file = read.get(clip.file) ?? NOT_READ;
      const size = `${String(clip.width)}×${String(clip.height)}`;
      return {
        ...file,
        clip,
        cloud: clip.local === false,
        timing: file.timing ?? nominalTiming(clip),
        picture: file.timing === null ? size : `${size} · ${clipRate(file.timing).toFixed(1)} fps`,
        details: clipDetails(clip),
        early: clip.audio === null ? null : tooEarlyWords(clip),
      };
    });
  });
  /** The tiles with a video, or about to have one. */
  private readonly playable = computed(() =>
    this.tiles().filter((tile) => !tile.cloud && tile.error === null),
  );
  /** Every video there is to play knows its length: the transport works. */
  protected readonly ready = computed(() => {
    const playable = this.playable();
    return playable.length > 0 && playable.every((tile) => tile.loaded);
  });
  /** The world's time the segment's clips show, on the host clock. */
  private readonly extent = computed(() => clipsExtent(this.tiles()) ?? { fromMs: 0, toMs: 0 });
  private readonly fromMs = computed(() => this.extent().fromMs);
  /** The extent's length, in seconds. */
  protected readonly duration = computed(() => {
    const { fromMs, toMs } = this.extent();
    return (toMs - fromMs) / 1000;
  });
  /** The master clock: where the grid is, in seconds into the extent. */
  protected readonly time = signal(0);
  /** The master clock `W`: the world's instant the grid shows, on the host clock. */
  private readonly worldMs = computed(() => this.fromMs() + this.time() * 1000);
  protected readonly playing = signal(false);
  protected readonly speed = signal<number>(1);
  /** The clips with a sound track on this device. */
  protected readonly audible = computed(() =>
    this.playable()
      .map((tile) => tile.clip)
      .filter((clip) => clip.audio !== null),
  );
  /** The camera chosen for the sound, null for none; undefined until one is. */
  private readonly soundChoice = signal<string | null | undefined>(undefined);
  /** The camera heard: the first with sound (the host's, which has the microphone) by default. */
  protected readonly sound = computed<string | null>(() => {
    const cameras = this.audible().map((clip) => clip.camera);
    const choice = this.soundChoice();
    return choice === undefined
      ? (cameras.at(0) ?? null)
      : choice !== null && cameras.includes(choice)
        ? choice
        : null;
  });
  /** The sound's way to the speakers, which holds it back until its picture (T6.2). */
  private readonly speakers = new ClipSound(this.globals);
  /** The tile heard; null with none, or one whose sound is too early to be played. */
  private readonly heard = computed(
    () =>
      this.tiles().find((tile) => tile.clip.camera === this.sound() && tile.early === null) ?? null,
  );
  protected readonly moves = computed(() =>
    clipMoves(this.attempt(), this.segment(), this.fromMs()),
  );
  protected readonly current = computed(() => moveAt(this.moves(), this.worldMs()));
  /** The transport and the 3D cube are shown with a clip on this device (not all in the cloud, T3.3). */
  protected readonly cubeShown = computed(() => this.clips().some((clip) => clip.local !== false));
  /** The 3D cube's aspect ratio: twice the first clip's. */
  protected readonly cubeAspect = computed(() => {
    const clip = this.clips().at(0);
    return clip === undefined || clip.width <= 0 || clip.height <= 0
      ? CUBE_ASPECT_DEFAULT
      : Math.round(Math.min(4, Math.max(1, (2 * clip.width) / clip.height)) * 1000) / 1000;
  });
  /** The first tile's camera: the view and the mirror are kept per camera label (T3.10). */
  protected readonly camera = computed(() => this.clips().at(0)?.camera ?? null);
  /**
   * The choice for the first tile's camera: as kept on this device (and merged with the account's), else
   * the defaults, the cube seen straight on from the front without a mirror.
   */
  protected readonly choice = computed<ViewerChoice>(() => {
    const camera = this.camera();
    return (camera === null ? null : this.settings.viewerChoiceFor(camera)) ?? VIEWER_DEFAULT;
  });
  protected readonly mirror = computed(() => this.choice().mirror);
  /** `cubing/twisty` could not load: no 3D cube. */
  protected readonly pictureError = signal<string | null>(null);
  /** `cubing/twisty` has defined `<twisty-player>`. */
  private readonly playerReady = signal(false);
  /** The attempt's gyro samples, once read (T3.8). */
  private readonly track = signal<GyroTrack | null>(null);
  protected readonly orientationState = signal<OrientationState>('none');
  private readonly orientationError = signal<string | null>(null);
  /** The sample the cube is shown upright at; null without a track. */
  private readonly reference = signal<Quat | null>(null);
  /** Where in the extent the reference was taken, in seconds. */
  private readonly zeroedAt = signal(0);
  /** "Raw": the samples as recorded, without the reference. */
  protected readonly raw = signal(false);
  /** The line under the cube: where its orientation comes from. */
  protected readonly orientationText = computed(() => {
    switch (this.orientationState()) {
      case 'none':
        return 'Orientation not recorded: the attempt has no gyroscope file. The cube turns with the moves, upright.';
      case 'reading':
        return 'Reading the orientation…';
      case 'failed':
        return this.orientationError() ?? 'The orientation could not be read.';
      case 'ready': {
        const track = this.track();
        const from =
          track !== null && track.truncatedStart && track.hostMs.length > 0
            ? ` Not recorded before ${((track.hostMs[0] - this.fromMs()) / 1000).toFixed(2)} s.`
            : '';
        return this.raw()
          ? `Orientation from the gyroscope, as recorded (its yaw is arbitrary).${from}`
          : `Orientation from the gyroscope, zeroed at ${this.zeroedAt().toFixed(2)} s.${from}`;
      }
    }
  });
  protected readonly downloading = signal(false);
  protected readonly downloadError = signal<string | null>(null);
  /**
   * What Download gives: the clips still on this device (T3.3), their frame times, the gyroscope
   * file when the attempt has one (T3.7) and the record. An attempt with a phone's clips (T4.2) has
   * four or more: "all 4 clips".
   */
  protected readonly downloadText = computed(() => {
    const { video, gyro } = this.attempt();
    const rest = gyro === null ? ' and attempt.json' : ', the gyroscope and attempt.json';
    const here = video.filter((clip) => clip.local !== false).length;
    if (here === video.length) {
      if (video.length === 1) {
        return `the clip, its frame times${rest}`;
      }
      const every = video.length === 2 ? 'both clips' : `all ${String(video.length)} clips`;
      return `${every}, their frame times${rest}`;
    }
    if (here === 0) {
      return `the frame times${rest} (the clips are in the cloud)`;
    }
    const onDevice = here === 1 ? 'the clip' : `the ${String(here)} clips`;
    return `${onDevice} on this device, the frame times${rest}`;
  });
  /** Incremented by every read of a segment's clips: a slower, older read then knows it lost. */
  private reads = 0;
  /** The same for the gyro file. */
  private gyroReads = 0;
  /** The animation frame waited for while it plays. */
  private frameHandle: number | null = null;
  /** Where the master clock was, in seconds, and `performance.now()` then: it runs on from there. */
  private anchor = { seconds: 0, nowMs: 0 };
  /** The master clock follows the videos as they begin to play, until this time; null after it. */
  private startBy: number | null = null;
  /** The videos catching up by their rate since a seek while playing, and until when they may. */
  private readonly settling = new Map<HTMLVideoElement, number>();
  /** The 3D cube, on the player element it was made for. */
  private cube: ClipCube | null = null;
  private cubeOn: HTMLElement | null = null;
  /** The dialog was opened once: once it closes, it stays closed. */
  private shown = false;

  constructor() {
    // Modal as soon as it is on the page, and Esc closes it. The focus goes to the dialog itself, not
    // to its first button: the keys are the transport's while no control has it.
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (!dialog.open && !this.shown) {
        this.shown = true;
        dialog.showModal();
        dialog.focus();
      }
    });
    // The 3D cube's element (the scramble view's chunk); the moves list is the record without it.
    inject(TWISTY_LOADER)().then(
      () => {
        this.playerReady.set(true);
      },
      (error: unknown) => {
        this.pictureError.set(errorMessage(error));
      },
    );
    // The segment's clips, read from the file system, behind object URLs: again when the segment or
    // what the record says of its clips changes, not with every other change of the record.
    const clipsKey = computed(() => {
      const { session, index } = this.attempt();
      return JSON.stringify([session, index, this.clips()]);
    });
    effect(() => {
      clipsKey();
      untracked(() => {
        this.readClips();
      });
    });
    // The attempt's gyro file, once per attempt shown (T3.8).
    effect(() => {
      const record = this.attempt();
      untracked(() => {
        void this.readGyro(record);
      });
    });
    // The 3D cube on its element, loaded with the segment; a new element gets a new cube.
    effect(() => {
      const element = this.cubeElement()?.nativeElement ?? null;
      const ready = this.playerReady();
      const segment = this.segment();
      const moves = this.moves();
      const scramble = this.attempt().scramble;
      untracked(() => {
        if (element === null || !ready) {
          this.cube?.dispose();
          this.cube = null;
          this.cubeOn = null;
          return;
        }
        if (this.cubeOn !== element) {
          this.cube?.dispose();
          const player = cubePlayerOf(element);
          this.cube = player === null ? null : new ClipCube(player);
          this.cubeOn = element;
          // The user dragged the cube: the view is kept for the first tile's camera (T3.10).
          this.cube?.onDrag((orbit) => {
            this.onDrag(orbit);
          });
        }
        if (this.cube !== null) {
          this.cube.load(
            segment === 'solve' ? scramble : '',
            moves.map((move) => move.m),
          );
          this.cube.show(this.current(), true);
          this.cube.orient(this.orientationNow());
          this.cube.view(orbitOf(this.choice()));
        }
      });
    });
    // The view and the mirror kept for the first tile's camera, as they change (T3.10): a preset, a drag's
    // orbit saved, the mirror, or a merge with the account's. The cube is asked for the view only
    // when it is not there already (a drag's orbit, saved rounded, moves nothing).
    effect(() => {
      const choice = this.choice();
      this.cubeElement();
      this.playerReady();
      untracked(() => {
        if (this.cube !== null) {
          this.cube.view(orbitOf(choice));
          this.reorient();
        }
      });
    });
    // The reference: the sample at the extent's start, for each segment and track.
    effect(() => {
      const track = this.track();
      const fromMs = this.fromMs();
      untracked(() => {
        this.reference.set(track === null ? null : referenceAt(track, fromMs));
        this.zeroedAt.set(0);
        this.reorient();
      });
    });
    // The attempt whose clips are viewed (T3.9, `clips.viewed`), once per attempt shown.
    let viewed: string | null = null;
    effect(() => {
      const record = this.attempt();
      untracked(() => {
        const key = `${record.session}/${String(record.index)}`;
        if (viewed === key) {
          return;
        }
        viewed = key;
        this.diagnostics.record(
          'clips.viewed',
          {
            clips: record.video.length,
            local: record.video.filter((clip) => clip.local !== false).length,
            gyro: record.gyro !== null,
          },
          { session: record.session, attempt: record.index },
        );
      });
    });
    // The sound of the tile chosen, held back until its picture (T6.2), at the speed it plays at.
    effect(() => {
      const videos = this.videos().map(({ nativeElement }) => nativeElement);
      const heard = this.heard();
      const ready = this.ready();
      const speed = this.speed();
      this.speakers.ready();
      untracked(() => {
        this.speakers.keep(videos);
        const video = videos.find((element) => element.dataset['file'] === heard?.clip.file);
        if (!ready || heard === null || video === undefined) {
          this.speakers.hear(null);
          return;
        }
        const delayMs = soundDelayMs(heard.clip);
        if (delayMs > 0) {
          this.speakers.start();
        }
        this.speakers.hear(video, delayMs, speed);
      });
    });
    // The move shown stays in sight in the list.
    effect(() => {
      const current = this.current();
      const list = this.list()?.nativeElement;
      if (current < 0 || list === undefined) {
        return;
      }
      const item = list.children.item(current);
      if (item !== null && typeof item.scrollIntoView === 'function') {
        item.scrollIntoView({ block: 'nearest' });
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.reads++;
      this.gyroReads++;
      this.halt();
      this.cube?.dispose();
      this.cube = null;
      this.speakers.close();
      this.revokeUrls();
    });
  }

  /**
   * Whether a tile is silent: all but the one heard, and that one too until the audio may run when its
   * sound must wait for its picture (T6.2): it would play ahead of it.
   */
  protected mutedNow(tile: ClipTile): boolean {
    const heard = this.heard();
    return (
      tile.clip.camera !== heard?.clip.camera ||
      (soundDelayMs(heard.clip) > 0 && !this.speakers.missing && !this.speakers.ready())
    );
  }

  protected hasClips(segment: VideoSegment): boolean {
    return this.attempt().video.some((clip) => clip.segment === segment);
  }

  protected choose(segment: VideoSegment): void {
    this.chosen.set(segment);
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected focusDialog(): void {
    this.dialog().nativeElement.focus();
  }

  /**
   * A press of a button with the mouse or a finger leaves the focus with the dialog, so that the
   * keys go on working after it; a button reached with Tab keeps its own.
   */
  protected keepFocus(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('button') !== null) {
      event.preventDefault();
      this.focusDialog();
    }
  }

  /** Space plays and pauses, `,` and `.` step by a frame, while no control has the focus. */
  protected onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest('button, input, select, textarea, a[href], summary') !== null)
    ) {
      return;
    }
    switch (event.key) {
      case ' ':
        if (!event.repeat) {
          this.toggle();
        }
        break;
      case ',':
        this.step(-1);
        break;
      case '.':
        this.step(1);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  protected onLoaded(file: string): void {
    this.patch(file, { loaded: true });
    this.placeTiles();
  }

  /** The browser cannot play the file: its tile says so, and the others go on. */
  protected onUnplayable(file: string, video: HTMLVideoElement): void {
    this.revoke(this.read().get(file)?.url ?? null);
    this.patch(file, {
      url: null,
      error: `The clip could not be played: ${video.error?.message || 'the browser does not say why.'}`,
    });
  }

  /** A double click on a tile: its video on the whole screen, and back. */
  protected toggleFullscreen(video: HTMLVideoElement): void {
    const change =
      this.document.fullscreenElement === video
        ? this.document.exitFullscreen()
        : video.requestFullscreen();
    change.catch(() => {
      // The browser refused (a frame without the permission, say): the tile stays as it is.
    });
  }

  protected toggle(): void {
    if (this.playing()) {
      this.pause();
    } else {
      this.play();
    }
  }

  /** Plays from where the master clock is; from the start when it is at the end. */
  private play(): void {
    if (!this.ready() || this.playing()) {
      return;
    }
    if (this.time() >= this.duration()) {
      this.goTo(0, true);
    }
    const heard = this.heard();
    if (heard !== null && soundDelayMs(heard.clip) > 0) {
      this.speakers.start();
    }
    this.speakers.play();
    this.playing.set(true);
    this.startBy = this.now() + START_MS;
    this.placeTiles();
    this.nextFrame();
  }

  /**
   * Where the videos that play stand between them, in seconds into the extent: the mean of the world's
   * instants they show; null when none has a picture, and there is nothing to wait for.
   */
  private whereTheyAre(): number | null {
    const worldMs = this.worldMs();
    const shown = this.loadedTiles()
      .filter(({ tile }) => placeAt(tile, worldMs).inside)
      .map(({ video, tile }) => clipHostMs(tile.clip, video.currentTime));
    return shown.length === 0
      ? null
      : shown.reduce((sum, ms) => sum + (ms - this.fromMs()), 0) / shown.length / 1000;
  }

  /** Pauses, every tile then put where the master clock stopped. */
  private pause(): void {
    this.halt();
    this.placeTiles();
  }

  /** Stops the master clock. */
  private halt(): void {
    this.playing.set(false);
    this.speakers.stop();
    this.startBy = null;
    this.settling.clear();
    if (this.frameHandle !== null) {
      this.globals.cancelAnimationFrame?.(this.frameHandle);
      this.frameHandle = null;
    }
  }

  /** While it plays, on every animation frame: the master clock moves on, and all follow. */
  private nextFrame(): void {
    const request = this.globals.requestAnimationFrame;
    if (request === undefined) {
      return;
    }
    this.frameHandle = request(() => {
      this.frameHandle = null;
      if (this.startBy === null) {
        const elapsed = (this.now() - this.anchor.nowMs) / 1000;
        this.goTo(this.anchor.seconds + elapsed * this.speed(), false);
      } else {
        const there = this.whereTheyAre();
        this.goTo(Math.max(this.time(), there ?? 0), false);
        if (there === null || this.now() >= this.startBy) {
          this.startBy = null;
          this.setAnchor();
        }
      }
      if (this.time() >= this.duration()) {
        this.pause();
      } else {
        this.nextFrame();
      }
    });
  }

  private now(): number {
    return this.globals.performance?.now() ?? Date.now();
  }

  /** The master clock runs on from where it is now. */
  private setAnchor(): void {
    this.anchor = { seconds: this.time(), nowMs: this.now() };
  }

  /** The scrub bar, or a move clicked: the grid goes to `seconds` into the extent. */
  protected seek(seconds: number): void {
    if (this.ready()) {
      this.goTo(seconds, true);
      this.setAnchor();
      if (this.playing()) {
        this.speakers.jump();
      }
    }
  }

  /** A frame of the fastest tile, back or forward, paused. */
  protected step(direction: 1 | -1): void {
    const fastest = fastestClip(this.playable());
    if (!this.ready() || fastest === null) {
      return;
    }
    this.halt();
    this.goTo((stepFrom(fastest, this.worldMs(), direction) - this.fromMs()) / 1000, true);
  }

  protected setSpeed(speed: number): void {
    this.speed.set(speed);
    this.setAnchor();
    this.placeTiles();
  }

  /** The camera heard, by its label; the empty string for none. */
  protected setSound(camera: string): void {
    this.soundChoice.set(camera === '' ? null : camera);
  }

  /**
   * The master clock at `seconds` into the extent: the tiles there, the move shown, the cube's state
   * (animated to the next move as the time passes it, rebuilt after a `seek`) and its orientation.
   */
  private goTo(seconds: number, seek: boolean): void {
    this.time.set(Math.min(this.duration(), Math.max(0, seconds)));
    this.placeTiles();
    if (this.cube !== null) {
      this.cube.show(this.current(), seek);
      this.cube.orient(this.orientationNow());
    }
  }

  /**
   * Every tile's video where the master clock puts it: playing along while it has a picture of that
   * instant, else paused on its first or last frame; seeked when it is not there (`needsSeek`). A
   * video seeked while it plays lands late, by the time the seek took, and then catches up by its
   * rate rather than by seek after seek (`SETTLE_MS`).
   */
  private placeTiles(): void {
    const worldMs = this.worldMs();
    for (const { video, tile } of this.loadedTiles()) {
      const { seconds, inside } = placeAt(tile, worldMs);
      const { frameMs } = tile.timing;
      if (!this.playing() || !inside) {
        if (!video.paused) {
          video.pause();
        }
        this.settling.delete(video);
        if (needsSeek(video.currentTime, seconds, frameMs, false)) {
          video.currentTime = seconds;
        }
        continue;
      }
      if (this.startBy === null && !video.seeking) {
        this.keepUp(video, seconds, frameMs);
      }
      if (video.paused && !video.ended) {
        if (video.playbackRate !== this.speed()) {
          video.playbackRate = this.speed();
        }
        video.play().catch(() => {
          // Refused, or paused again before it began: the clock's next frame asks again.
        });
      }
    }
  }

  /** The tiles whose video knows its length, each with its element. */
  private loadedTiles(): { video: HTMLVideoElement; tile: ClipTile }[] {
    const tiles = this.playable();
    return this.videos().flatMap(({ nativeElement: video }) => {
      const tile = tiles.find(({ clip }) => clip.file === video.dataset['file']);
      return tile?.loaded === true ? [{ video, tile }] : [];
    });
  }

  /** A playing video at its wanted time: seeked when it is away from it, or catching up by its rate. */
  private keepUp(video: HTMLVideoElement, seconds: number, frameMs: number): void {
    const now = this.now();
    let rate = this.speed();
    const until = this.settling.get(video);
    if (until !== undefined && now < until) {
      rate = catchUpRate(video.currentTime, seconds, frameMs, rate);
    } else if (needsSeek(video.currentTime, seconds, frameMs, true)) {
      video.currentTime = seconds;
      this.settling.set(video, now + SETTLE_MS);
    }
    if (video.playbackRate !== rate) {
      video.playbackRate = rate;
    }
  }

  /** "Re-zero": the orientation at this moment becomes upright. */
  protected rezero(): void {
    const track = this.track();
    if (track === null) {
      return;
    }
    this.reference.set(referenceAt(track, this.worldMs()));
    this.zeroedAt.set(this.time());
    this.reorient();
  }

  /** "Raw": the samples as recorded, or relative to the reference. */
  protected setRaw(raw: boolean): void {
    this.raw.set(raw);
    this.reorient();
  }

  /** "Turn ◀ / ▶": the view `degrees` further around the cube (to the right when positive). */
  protected turn(degrees: number): void {
    const from = this.viewFrom();
    this.applyView(from.latitude, from.longitude + degrees);
  }

  /** "Tilt ▲ / ▼": the view `degrees` higher over the cube (lower when negative), within ±90°. */
  protected tilt(degrees: number): void {
    const from = this.viewFrom();
    this.applyView(from.latitude + degrees, from.longitude);
  }

  /** "Behind": the view from behind the cube, at the same height. */
  protected behind(): void {
    this.applyView(this.viewFrom().latitude, 180);
  }

  /** "Reset view": the view from the front, level with the cube. */
  protected resetView(): void {
    this.applyView(0, 0);
  }

  /** "Mirror": the reflection of the orientation shown, kept for the first tile's camera. */
  protected setMirror(value: string): void {
    const camera = this.camera();
    if (!isMirror(value) || camera === null) {
      return;
    }
    const current = this.choice();
    this.settings.setViewerChoice(camera, viewerChoice(current.latitude, current.longitude, value));
    this.reorient();
  }

  /**
   * Where the view is now, or is on its way to: the player's camera as it last reported it (a drag
   * included) or as last asked, else the choice.
   */
  private viewFrom(): Orbit {
    return this.cube?.target ?? orbitOf(this.choice());
  }

  /** Points the player's camera and keeps the view for the first tile's camera. */
  private applyView(latitude: number, longitude: number): void {
    const camera = this.camera();
    const next = viewerChoice(latitude, longitude, this.choice().mirror);
    if (camera !== null) {
      this.settings.setViewerChoice(camera, next);
    }
    this.cube?.view(orbitOf(next));
  }

  /** The user dragged the cube to `orbit`: kept for the first tile's camera, to a tenth of a degree. */
  private onDrag(orbit: Orbit): void {
    const camera = this.camera();
    if (camera !== null) {
      this.settings.setViewerChoice(
        camera,
        viewerChoice(orbit.latitude, orbit.longitude, this.choice().mirror),
      );
    }
  }

  /** Downloads the clips' MP4s and frames files, the gyro file when there is one, and attempt.json. */
  protected async download(): Promise<void> {
    const record = this.attempt();
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      // A clip deleted once uploaded (T3.3) has its frames file here, not its MP4; the gyro file
      // (T3.7) stays on the device with the frames files.
      const names = [
        ...record.video.flatMap((clip) =>
          clip.local === false ? [clip.framesFile] : [clip.file, clip.framesFile],
        ),
        ...(record.gyro === null ? [] : [record.gyro.file]),
      ];
      const blobs = await Promise.all(
        names.map((name) => this.files.read(record.session, record.index, name)),
      );
      for (const [at, blob] of blobs.entries()) {
        downloadBlob(this.globals, this.document, attemptFileName(record, names[at]), blob);
      }
      downloadJson(this.globals, this.document, attemptFileName(record, 'attempt.json'), record);
      this.diagnostics.record(
        'files.downloaded',
        { what: 'clips', files: names.length + 1, names: [...names, 'attempt.json'] },
        { session: record.session, attempt: record.index },
      );
    } catch (error: unknown) {
      this.downloadError.set(`The files could not be downloaded: ${errorMessage(error)}`);
    } finally {
      this.downloading.set(false);
    }
  }

  /** The cube's orientation at the current time, after a change of reference. */
  private reorient(): void {
    this.cube?.orient(this.orientationNow());
  }

  /**
   * The orientation to show now, in cubing.js's frame: the gyro sample at the master clock's instant,
   * relative to the reference unless raw, in the camera's mirror; null without a track, or before a
   * truncated file's first sample.
   */
  private orientationNow(): Quat | null {
    const track = this.track();
    if (track === null) {
      return null;
    }
    const q = orientationAt(track, this.worldMs());
    return q === null
      ? null
      : shownOrientation(q, this.raw() ? null : this.reference(), this.mirror());
  }

  /** Reads the segment's clips together, each tile's shown as it comes, from the segment's start. */
  private readClips(): void {
    const read = ++this.reads;
    this.halt();
    this.revokeUrls();
    this.read.set(new Map());
    this.time.set(0);
    const { session, index } = this.attempt();
    for (const clip of this.clips()) {
      void this.readClip(clip, session, index, () => read === this.reads);
    }
  }

  /** A clip's frame times and, unless it is in the cloud, its MP4. */
  private async readClip(
    clip: VideoClip,
    session: string,
    index: number,
    wanted: () => boolean,
  ): Promise<void> {
    const frames = this.readTiming(clip, session, index);
    try {
      const blob = clip.local === false ? null : await this.files.read(session, index, clip.file);
      const timing = await frames;
      if (!wanted()) {
        return;
      }
      const urls = this.globals.URL;
      if (blob !== null && urls === undefined) {
        throw new Error('this browser cannot show files (no URL.createObjectURL).');
      }
      this.patch(clip.file, {
        timing,
        url: blob === null ? null : (urls?.createObjectURL(blob) ?? null),
      });
    } catch (error: unknown) {
      if (wanted()) {
        this.patch(clip.file, { error: `The clip could not be read: ${errorMessage(error)}` });
      }
    }
  }

  /**
   * When a clip's frames come, from its frames file; null when it cannot be read: the clip then plays
   * by the rate its record says.
   */
  private async readTiming(
    clip: VideoClip,
    session: string,
    index: number,
  ): Promise<ClipTiming | null> {
    try {
      const blob = await this.files.read(session, index, clip.framesFile);
      return clipTiming(clip, parseFrames(JSON.parse(await blob.text())));
    } catch {
      return null;
    }
  }

  private patch(file: string, change: Partial<ClipFile>): void {
    this.read.update((read) =>
      new Map(read).set(file, { ...(read.get(file) ?? NOT_READ), ...change }),
    );
  }

  /** The attempt's gyro file (T3.8), parsed into its track; a failure is one line under the cube. */
  private async readGyro(record: AttemptRecord): Promise<void> {
    const read = ++this.gyroReads;
    this.track.set(null);
    this.orientationError.set(null);
    if (record.gyro === null) {
      this.orientationState.set('none');
      return;
    }
    this.orientationState.set('reading');
    try {
      const blob = await this.files.read(record.session, record.index, record.gyro.file);
      const text = await blob.text();
      if (read !== this.gyroReads) {
        return;
      }
      this.track.set(gyroTrack(parseGyro(JSON.parse(text))));
      this.orientationState.set('ready');
    } catch (error: unknown) {
      if (read === this.gyroReads) {
        this.orientationError.set(`The orientation could not be read: ${errorMessage(error)}`);
        this.orientationState.set('failed');
      }
    }
  }

  private revoke(url: string | null): void {
    if (url !== null) {
      this.globals.URL?.revokeObjectURL(url);
    }
  }

  /** Lets go of the clips' object URLs. */
  private revokeUrls(): void {
    for (const { url } of this.read().values()) {
      this.revoke(url);
    }
  }
}

/** The orbit of a choice: its angles. */
function orbitOf(choice: ViewerChoice): Orbit {
  return { latitude: choice.latitude, longitude: choice.longitude };
}
