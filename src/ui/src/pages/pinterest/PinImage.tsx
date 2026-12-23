// The pin's picture, apart from the week's other pieces: the Dashboard's card shows it too.
import { ImageBrokenIcon } from "@phosphor-icons/react/dist/csr/ImageBroken";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { useRef, useState } from "react";
import { Spinner } from "../../components/ui/Spinner";
import { imageBusy, type Pin, squarePin } from "./week";

/** The rendered pin: a picture in the pin's own shape (`squarePin`), a spinner while it renders, a broken picture when the
 * render failed (interactions, *States and failures*). The logo is in the render itself.
 * `compact` (the desktop list's thumbnail, too small for words) names the spinner instead of
 * writing beside it; the card says it in a chip. A slideshow shows its cover, or with `play`
 * plays (the Pin tab and the phone's pin page). */
export function PinImage({
  pin,
  className = "",
  compact = false,
  play = false,
}: {
  pin: Pin;
  className?: string;
  compact?: boolean;
  play?: boolean;
}) {
  const { render } = pin.media;
  const remaking = pin.remaking != null;
  const busy = imageBusy(pin);
  const video = pin.pattern === "video";
  const picture = video ? pin.cover_url : pin.media_url;
  const playing = play && video && render === "done" && !remaking && pin.media_url != null;
  return (
    <figure
      className={`pp-img ${squarePin(pin.pattern) ? "pp-img--square" : ""} ${remaking ? "is-remaking" : ""} ${className}`.trim()}
    >
      {playing && pin.media_url ? (
        <PinPlayer pin={pin} src={pin.media_url} />
      ) : (
        picture &&
        render !== "failed" && (
          <img
            className="pp-img__photo"
            src={picture}
            alt={`${pin.listing_name} pin`}
            draggable={false}
          />
        )
      )}
      {busy && (
        <span className="pp-img__busy" role="status" aria-label={compact ? busy : undefined}>
          <Spinner />
          {!compact && <span>{busy}</span>}
        </span>
      )}
      {render === "failed" && (
        <span className="pp-img__broken" role="img" aria-label="The image didn't render">
          <ImageBrokenIcon aria-hidden="true" />
          <span>{pin.media.render_error ?? "The image didn't render"}</span>
        </span>
      )}
    </figure>
  );
}

/** A slideshow playing muted, looping and inline, so an iPhone plays it without a tap; the
 * round button pauses and plays it (interactions, *Accessibility*). Lifted from the
 * prototype's `PinPlayer`, playing the pin's own MP4. */
function PinPlayer({ pin, src }: { pin: Pin; src: string }) {
  const clip = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const toggle = () => {
    const video = clip.current;
    if (!video) return;
    if (video.paused) void video.play()?.catch(() => setPaused(true));
    else video.pause();
  };
  return (
    <>
      <video
        ref={clip}
        className="pp-img__photo"
        src={src}
        poster={pin.cover_url ?? undefined}
        aria-label={`${pin.listing_name} slideshow`}
        muted
        loop
        autoPlay
        playsInline
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
      />
      <button
        type="button"
        className="pp-img__playpause"
        aria-label={paused ? "Play video" : "Pause video"}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      >
        {paused ? (
          <PlayIcon weight="fill" aria-hidden="true" />
        ) : (
          <PauseIcon weight="fill" aria-hidden="true" />
        )}
      </button>
    </>
  );
}
