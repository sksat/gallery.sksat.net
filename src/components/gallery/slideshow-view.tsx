import {
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@builder.io/qwik";

import { pickOverlayPreset } from "@shared/overlay/progress";
import { imageUrl, photoSize } from "./images";
import { captionOf, drawnWidth, fillsScreen, SLIDE_MS } from "./slideshow";
import type { MediaInfo } from "./types";

const S3_BASE = import.meta.env.VITE_S3_BASE_URL;
const IMAGE_BASE = import.meta.env.VITE_IMAGE_BASE_URL;

/** A photo that takes longer to load is passed over. */
const LOAD_MS = 30_000;
/** How long the pointer and the close button stay after the last move. */
const AWAKE_MS = 2500;
/** A finger that moves less is a tap. */
const TAP_PX = 12;
/** A finger's way across that steps. */
const SWIPE_PX = 40;

/**
 * Whether the screen of a closed slideshow is still being left. That takes
 * a moment, and the next one (Forward) may be on by then.
 */
const screen = { leaving: false };

type Slide = {
  photo: MediaInfo;
  src: string;
  /** Its thumbnail, blurred, behind a photo that leaves room beside it. */
  backdrop: string | null;
};

type Shown = Slide & {
  /** Counts up: a photo comes round again. */
  n: number;
  /** Stepped to by hand: a shorter fade. */
  quick: boolean;
};

interface SlideshowProps {
  /** What to show, in this order, round and round. */
  photos: MediaInfo[];
  /** A photo comes on. */
  onShow$: QRL<(photoId: string) => void>;
  /** With the photo to open, when it was the photo that was pressed. */
  onClose$: QRL<(photoId?: string) => void>;
}

/**
 * The photos one at a time over the whole screen, each fading into the next,
 * until it is closed. As in a video player, the pointer and the close button
 * show at first and whenever the mouse moves or a finger touches the screen,
 * and go again soon after. A press opens the photo shown, and ←/→ or a swipe
 * step. The next photo is loaded ahead, one only, and nothing is loaded while
 * the page is hidden.
 */
export const Slideshow = component$<SlideshowProps>((props) => {
  const root = useSignal<HTMLElement>();
  const closer = useSignal<HTMLButtonElement>();
  // The photo shown, over the ones it fades in on.
  const slides = useSignal<Shown[]>([]);
  /** The pointer and the close button show. */
  const awake = useSignal(true);

  // A visible task is intended: it runs for as long as this is on screen.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const { photos } = props;
    const ended = new AbortController();
    const { signal } = ended;
    const before = document.activeElement as HTMLElement | null;
    root.value?.focus({ preventScroll: true });

    let opens = false;
    const close = () => {
      if (!signal.aborted) void props.onClose$();
    };

    const visible = () =>
      new Promise<void>((done) => {
        if (!document.hidden) return done();
        const on = () => {
          if (document.hidden) return;
          document.removeEventListener("visibilitychange", on);
          done();
        };
        document.addEventListener("visibilitychange", on, { signal });
      });

    /** A photo ready to be drawn, or null when it does not load. */
    const load = async (photo: MediaInfo): Promise<Slide | null> => {
      const screen = { width: innerWidth, height: innerHeight };
      const src = imageUrl(
        S3_BASE,
        photo,
        IMAGE_BASE,
        pickOverlayPreset(
          drawnWidth(photoSize(photo), screen),
          devicePixelRatio || 1,
        ),
      );
      const img = new Image();
      img.src = src;
      let late = 0;
      const timeout = new Promise<never>((_, fail) => {
        late = window.setTimeout(() => fail(new Error("timeout")), LOAD_MS);
      });
      try {
        await Promise.race([img.decode(), timeout]);
      } catch {
        // Lets go of a request still open.
        img.src = "";
        return null;
      } finally {
        window.clearTimeout(late);
      }
      const size = { width: img.naturalWidth, height: img.naturalHeight };
      return {
        photo,
        src,
        backdrop: fillsScreen(size, screen)
          ? null
          : imageUrl(S3_BASE, photo, IMAGE_BASE, "h240"),
      };
    };

    /** The step asked for by hand, until it is taken. */
    let asked: 1 | -1 | null = null;
    let endTurn: (() => void) | undefined;
    const step = (by: 1 | -1) => {
      asked = by;
      endTurn?.();
    };
    let timer = 0;
    let startTimer: (() => void) | undefined;
    /** A photo's turn, or less when a step is asked for. */
    const turn = () =>
      new Promise<void>((done) => {
        if (asked !== null) return done();
        endTurn = () => {
          window.clearTimeout(timer);
          endTurn = startTimer = undefined;
          done();
        };
        startTimer = () => {
          window.clearTimeout(timer);
          if (!document.hidden)
            timer = window.setTimeout(() => endTurn?.(), SLIDE_MS);
        };
        startTimer();
      });
    /** Until a step is asked for. */
    const stepped = () =>
      new Promise<void>((done) => {
        if (asked !== null) return done();
        endTurn = done;
      });
    // No turn passes unseen: the photo's starts again with the page back.
    document.addEventListener("visibilitychange", () => startTimer?.(), {
      signal,
    });

    // One after another: called while its code still loads, Qwik runs the
    // later call first.
    let told: Promise<unknown> = Promise.resolve();
    const tell = (photoId: string) => {
      told = told.then(() => props.onShow$(photoId)).catch(console.error);
    };

    const run = async () => {
      const count = photos.length;
      const around = (i: number) => (i + count) % count;
      /** The photo shown. */
      let on = -1;
      let ahead: { at: number; slide: Promise<Slide | null> } | undefined;
      for (let n = 0; ; n++) {
        let by = asked ?? 1;
        let quick = asked !== null;
        asked = null;
        let at = on;
        let slide: Slide | null = null;
        for (let failed = 0; !slide;) {
          await visible();
          at = around(at + by);
          const loading = ahead?.at === at ? ahead.slide : load(photos[at]);
          ahead = undefined;
          const got = await Promise.race([loading, stepped()]);
          if (signal.aborted) return;
          if (asked !== null) {
            // However long it takes to load, a step does not wait for it. The
            // first one on asks for this very photo, a second passes it over,
            // and one the other way starts from the photo still shown.
            if (asked !== by) at = Math.max(on, 0);
            else if (!quick && on >= 0) {
              ahead = { at, slide: loading };
              at = around(at - by);
            }
            by = asked;
            quick = true;
            asked = null;
            continue;
          }
          slide = got ?? null;
          // None of them loads (offline): not a request after another.
          if (!slide && ++failed % count === 0) {
            asked = null;
            await turn();
          }
        }
        await visible();
        if (signal.aborted) return;
        on = at;
        slides.value = [...slides.value.slice(-2), { ...slide, n, quick }];
        tell(slide.photo.id);
        // A single photo just stays.
        if (count === 1) return;
        const next = around(at + 1);
        ahead = { at: next, slide: load(photos[next]) };
        await turn();
      }
    };
    void run();

    // Keep the screen on; the lock is lost whenever the page is hidden.
    let lock: WakeLockSentinel | undefined;
    const stayOn = async () => {
      if (document.hidden) return;
      try {
        const got = await navigator.wakeLock?.request("screen");
        if (signal.aborted) void got?.release();
        else lock = got;
      } catch {
        // Refused (low battery): the screen may go dark, as it always does.
      }
    };
    void stayOn();
    document.addEventListener("visibilitychange", stayOn, { signal });

    // Leaving full screen (Esc there sends no key) ends it too; not when it
    // was the screen of the one before.
    let full = document.fullscreenElement !== null && !screen.leaving;
    document.addEventListener(
      "fullscreenchange",
      () => {
        if (document.fullscreenElement) full = true;
        else if (full) close();
      },
      { signal },
    );
    let sleep = 0;
    const wake = () => {
      awake.value = true;
      window.clearTimeout(sleep);
      sleep = window.setTimeout(() => {
        // Not from under the pointer, or with the focus on it.
        if (closer.value?.matches(":hover, :focus-visible")) wake();
        else awake.value = false;
      }, AWAKE_MS);
    };
    wake();
    const onCloser = (e: Event) =>
      closer.value?.contains(e.target as Node) ?? false;

    const el = root.value;
    el?.addEventListener(
      "pointermove",
      (e) => {
        // Chrome sends a move with none when what is under the pointer changes.
        if (e.movementX !== 0 || e.movementY !== 0) wake();
      },
      { signal },
    );
    // The page under it does not scroll. Not by its wheel events: Chrome
    // sends ones that cannot be cancelled until the pointer first moves in
    // full screen.
    const page = document.documentElement;
    page.style.overflow = "hidden";
    const openShown = () => {
      if (signal.aborted) return;
      const photo = slides.value.at(-1)?.photo;
      opens = photo !== undefined;
      void props.onClose$(photo?.id);
    };
    el?.addEventListener(
      "click",
      (e) => {
        if (!onCloser(e)) openShown();
      },
      { signal },
    );
    // Fingers are told apart here: Chrome sends no click for a tap after a
    // swipe. Without the browser's own gestures, no click follows a touch
    // either, which could land on the page under this.
    el?.addEventListener(
      "touchstart",
      (e) => {
        if (!onCloser(e)) e.preventDefault();
      },
      { signal, passive: false },
    );
    let finger:
      { id: number; x: number; y: number; wasAwake: boolean } | undefined;
    el?.addEventListener(
      "pointerdown",
      (e) => {
        // A second finger makes it neither a tap nor a swipe.
        finger =
          e.pointerType === "touch" && e.isPrimary && !onCloser(e)
            ? {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                wasAwake: awake.value,
              }
            : undefined;
        wake();
      },
      { signal },
    );
    el?.addEventListener(
      "pointerup",
      (e) => {
        if (finger?.id !== e.pointerId) return;
        const dx = e.clientX - finger.x;
        const dy = e.clientY - finger.y;
        const { wasAwake } = finger;
        finger = undefined;
        if (Math.hypot(dx, dy) < TAP_PX) {
          // The first tap only brings the close button back.
          if (wasAwake) openShown();
        } else if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy))
          step(dx < 0 ? 1 : -1);
      },
      { signal },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        // The browser's shortcuts.
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // Nothing under it gets the key.
        e.stopPropagation();
        // The close button's own.
        if (onCloser(e) && (e.key === "Enter" || e.key === " ")) return;
        e.preventDefault();
        if (e.key === "ArrowRight") step(1);
        else if (e.key === "ArrowLeft") step(-1);
        else if (e.key === "Escape") close();
        else if (e.key === "Tab") {
          // The one control there is.
          wake();
          closer.value?.focus();
        }
      },
      { signal, capture: true },
    );

    cleanup(() => {
      ended.abort();
      window.clearTimeout(timer);
      window.clearTimeout(sleep);
      page.style.overflow = "";
      void lock?.release();
      if (document.fullscreenElement) {
        screen.leaving = true;
        const left = () => {
          screen.leaving = false;
        };
        document.addEventListener("fullscreenchange", left, { once: true });
        document.exitFullscreen().catch(left);
      }
      // An open photo has the keys then, not the button behind it.
      if (!opens) before?.focus({ preventScroll: true });
    });
  });

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="スライドショー"
      data-testid="slideshow"
      class={[
        "fixed inset-0 z-50 touch-none overflow-hidden bg-black outline-none select-none",
        !awake.value && "cursor-none",
      ]}
    >
      {slides.value.map(({ n, quick, photo, src, backdrop }) => (
        <div
          key={n}
          data-testid="slideshow-slide"
          data-photo-id={photo.id}
          class={[
            "slideshow-slide absolute inset-0 overflow-hidden bg-black",
            quick && "is-quick",
          ]}
        >
          {backdrop && (
            <img
              src={backdrop}
              alt=""
              class="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
            />
          )}
          <img
            src={src}
            alt=""
            class={[
              "absolute inset-0 h-full w-full",
              backdrop ? "object-contain" : "object-cover",
            ]}
          />
          <p class="slideshow-caption absolute bottom-[max(1.75rem,env(safe-area-inset-bottom))] left-7 m-0 flex max-w-[calc(100%-3.5rem)] flex-wrap gap-x-3 gap-y-1 text-sm leading-snug text-white/85 [text-shadow:0_1px_2px_rgb(0_0_0/0.8),0_0_12px_rgb(0_0_0/0.5)]">
            {captionOf(photo).map((text) => (
              <span key={text}>{text}</span>
            ))}
          </p>
        </div>
      ))}
      <button
        ref={closer}
        type="button"
        aria-label="閉じる"
        title="閉じる"
        class={[
          "absolute top-[max(1rem,env(safe-area-inset-top))] right-4 grid size-11 place-items-center rounded-full bg-black/50 text-white/85 transition-opacity duration-300 hover:bg-black/70 hover:text-white focus-visible:outline-2 focus-visible:outline-white",
          !awake.value && "pointer-events-none opacity-0",
        ]}
        onClick$={() => props.onClose$()}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
});
