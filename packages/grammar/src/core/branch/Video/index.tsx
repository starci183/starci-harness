"use client"

import { withRegionGeometry } from "../../regionScope.js"
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react"
import { Skeleton as HeroSkeleton } from "@heroui/react"
import { assetSlotAttributes, type AssetSlotProps } from "../../leaf/Image/assetSlot.js"
import { reportUnresolvedStatics, useMediaUrl, type MediaSourceRef } from "../../leaf/Image/mediaSource.js"
import {
    attachScriptPlayer,
    pickVideoSource,
    readVideoSupport,
    type VideoPlayback,
    type VideoPlayerHandle,
    type VideoSource,
} from "./playback.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Slider, type SliderValue } from "../../leaf/Slider/index.js"
import { HeroExclamationTriangle, HeroNoSymbol } from "../../leaf/Icon/heroicons.js"
import { HeroCaptions, HeroPause, HeroPlay, HeroSpeakerWave, HeroSpeakerXMark } from "./glyphs.js"
import type { NoChildren } from "../../tier.js"

export type { VideoPlayback, VideoSource, VideoSourceType, VideoSupport } from "./playback.js"
export { pickVideoSource, playbackOf } from "./playback.js"

export type VideoRatio = "16:9" | "9:16" | "1:1"
export type VideoStatus = "idle" | "loading" | "ready" | "error" | "unsupported"

/** A WebVTT resource timed to the media: captions (speech and relevant sounds) or subtitles (a translation of the speech). */
export type VideoTrack = MediaSourceRef & {
    readonly kind?: "captions" | "subtitles"
    /** BCP 47 language tag of the track's text; required for subtitles. */
    readonly srcLang?: string
    /** Human-readable track name shown in the captions control. */
    readonly label: string
    /** The track shown at start. At most one. */
    readonly isDefault?: boolean
}

/** One named chapter along the video timeline. */
export type VideoChapter = {
    readonly id: string
    readonly label: string
    /** Start time in seconds (`>= 0`). */
    readonly startSeconds: number
}

/** Accessible names and status copy for Video; English by default, the app passes its own catalogue text. */
export type VideoLabels = {
    readonly error?: string
    readonly unsupported?: string
    readonly play?: string
    readonly pause?: string
    readonly seek?: string
    readonly mute?: string
    readonly unmute?: string
    readonly captionsOn?: string
    readonly captionsOff?: string
    readonly playbackRate?: string
    readonly chapters?: string
}

export type VideoProps = NoChildren & AssetSlotProps & {
    /** Accessible name of the video player. */
    readonly title: string
    /**
     * The files of this video, in the order of preference: the first the browser can play is the one it loads. An MP4 or
     * WebM plays natively, an HLS playlist (`application/vnd.apple.mpegurl`) natively where the platform reads it and
     * through hls.js elsewhere, and an MPEG-DASH manifest (`application/dash+xml`) through dash.js.
     */
    readonly sources: readonly VideoSource[]
    /** Poster image shown before playback starts. */
    readonly poster?: MediaSourceRef
    /** Aspect ratio of the stage. Default `"16:9"`. */
    readonly ratio?: VideoRatio
    /**
     * Grammar-owned transport controls (play/pause, seek scrubber, mute, captions, playback speed and chapters).
     * Default `true`; an ambient background loop sets `false` to render a bare video frame.
     */
    readonly controls?: boolean
    /** WebVTT captions or subtitles; never a placeholder track. When non-empty and `controls !== false`, a captions toggle appears. */
    readonly tracks?: readonly VideoTrack[]
    /** Named chapters along the timeline; when `controls !== false`, pressing a chapter jumps to `startSeconds`. */
    readonly chapters?: readonly VideoChapter[]
    /** Playback speeds offered in the controls bar (e.g. `[1, 1.5, 2]`); shown when two or more speeds are listed and `controls !== false`. */
    readonly rates?: readonly number[]
    /** Starts playing on its own, always muted and inline (a browser refuses sound without a press), and not at all under reduced motion. */
    readonly autoPlay?: boolean
    /** Loops playback when the video ends. */
    readonly loop?: boolean
    /** `"lazy"` (default) loads no stream until the box is near the viewport; `"eager"` loads it at once, for the first screen. */
    readonly loading?: "lazy" | "eager"
    /** Cross-origin tracks and streams need a CORS response; omission preserves ordinary media fetching. */
    readonly crossOrigin?: "anonymous" | "use-credentials"
    /** Optional caption or note rendered beneath the video. */
    readonly caption?: string
    /** Accessible labels and status copy; defaults to English. */
    readonly labels?: VideoLabels
    /** Unresolved video (a first load of its record): the ready box under a shimmer. A region tells it. */
    readonly isLoading?: boolean
}

type ChapterFillStyle = CSSProperties & {
    readonly "--_chapter-progress"?: string
}

const DEFAULT_LABELS = {
    error: "This video could not be loaded.",
    unsupported: "This browser cannot play this video.",
    play: "Play video",
    pause: "Pause video",
    seek: "Seek video",
    mute: "Mute audio",
    unmute: "Unmute audio",
    captionsOn: "Show captions",
    captionsOff: "Hide captions",
    playbackRate: "Playback speed",
    chapters: "Chapters",
} as const

/** Distance before the viewport at which a lazy video attaches its stream. */
const ATTACH_MARGIN_PX = 200
const ATTACH_MARGIN = `${ATTACH_MARGIN_PX}px`

/** Formats a time in seconds as `m:ss` (or `h:mm:ss` when at least one hour). */
export const formatVideoTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00"
    const total = Math.floor(seconds)
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const secs = total % 60
    const paddedSecs = secs < 10 ? `0${String(secs)}` : String(secs)
    if (hours > 0) {
        const paddedMins = minutes < 10 ? `0${String(minutes)}` : String(minutes)
        return `${String(hours)}:${paddedMins}:${paddedSecs}`
    }
    return `${String(minutes)}:${paddedSecs}`
}

const chapterProgressOf = (
    chapters: readonly VideoChapter[],
    index: number,
    currentTime: number,
    duration: number,
): { readonly progress: number; readonly isActive: boolean } => {
    const start = chapters[index]?.startSeconds ?? 0
    const nextStart = chapters[index + 1]?.startSeconds
    const end = nextStart ?? (duration > start ? duration : start + 1)
    const span = Math.max(0.001, end - start)
    const progress = Math.max(0, Math.min(1, (currentTime - start) / span))
    const isActive = currentTime >= start && (nextStart === undefined || currentTime < nextStart)
    return { progress, isActive }
}

/**
 * One element for every video the Grammar plays: MP4 and WebM natively, HLS natively where the platform reads it and by
 * hls.js elsewhere, MPEG-DASH by dash.js. The libraries are the Grammar's own dependencies, loaded by dynamic `import()`
 * only when a source needs them, never from a CDN.
 *
 * When `controls !== false` (the default), Video renders Grammar-owned transport controls (play/pause, seek scrubber,
 * mute, WebVTT captions, playback speeds and chapter navigation) plus a poster play cue. When `controls={false}`, it
 * renders a bare video frame for ambient loops.
 */
const VideoInner = ({
    title,
    sources,
    poster,
    ratio = "16:9",
    controls = true,
    tracks,
    chapters,
    rates,
    autoPlay = false,
    loop = false,
    loading = "lazy",
    crossOrigin,
    caption,
    labels,
    ...assetSlot
}: VideoProps) => {
    const urlOf = useMediaUrl()
    const rootRef = useRef<HTMLDivElement>(null)
    const videoRef = useRef<HTMLVideoElement>(null)

    const [isNear, setNear] = useState(loading === "eager")
    const [status, setStatus] = useState<VideoStatus>("idle")
    const [playback, setPlayback] = useState<VideoPlayback | null>(null)
    const [isPlaying, setPlaying] = useState(false)
    const [isMuted, setMuted] = useState(autoPlay)
    const [currentTime, setCurrentTime] = useState(0)
    const [duration, setDuration] = useState(0)
    const [playbackRate, setPlaybackRate] = useState(1)
    const hasTracks = tracks !== undefined && tracks.length > 0
    const defaultCaptionsOn = tracks?.some((track) => track.isDefault === true) === true
    const [captionsEnabled, setCaptionsEnabled] = useState(defaultCaptionsOn)

    const words = { ...DEFAULT_LABELS, ...labels }
    const posterUrl = poster === undefined ? null : urlOf(poster)
    const resolved = sources.flatMap((source) => {
        const url = urlOf(source)
        return url === null ? [] : [{ type: source.type, url }]
    })
    const key = resolved.map((entry) => `${entry.type}@${entry.url}`).join("|")

    useEffect(() => {
        if (isNear) return
        const root = rootRef.current
        if (root === null || typeof IntersectionObserver === "undefined") {
            setNear(true)
            return
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setNear(true)
                    observer.disconnect()
                }
            },
            { rootMargin: ATTACH_MARGIN },
        )
        observer.observe(root)
        return () => observer.disconnect()
    }, [isNear])

    useEffect(() => {
        if (!isNear) return
        const video = videoRef.current
        if (video === null) return
        for (const source of sources) {
            if (source.staticsKey !== undefined && urlOf(source) === null) reportUnresolvedStatics("Video", source)
        }
        const picked = pickVideoSource(resolved, readVideoSupport())
        if (picked === null) {
            setPlayback(null)
            setStatus(resolved.length === 0 && sources.length > 0 ? "error" : "unsupported")
            return
        }
        setPlayback(picked.playback)
        setStatus("loading")
        let handle: VideoPlayerHandle | null = null
        let isStale = false
        const start = () => {
            if (!autoPlay || isStale || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
            video.muted = true
            setMuted(true)
            void video.play().catch(() => undefined)
        }
        if (picked.playback === "native" || picked.playback === "native-hls") {
            video.src = picked.source.url
            video.load()
            start()
        } else {
            void attachScriptPlayer(picked.playback, video, picked.source.url, false, () => setStatus("error")).then(
                (attached) => {
                    if (attached === null) setStatus("unsupported")
                    else if (isStale) attached.destroy()
                    else {
                        handle = attached
                        start()
                    }
                },
                () => setStatus("error"),
            )
        }
        return () => {
            isStale = true
            handle?.destroy()
            video.removeAttribute("src")
            video.load()
        }
    }, [isNear, key, autoPlay])

    const syncTracks = useCallback((enabled: boolean) => {
        const video = videoRef.current
        if (video === null) return
        const list = video.textTracks
        for (let i = 0; i < list.length; i++) {
            const track = list[i]
            if (track !== undefined) track.mode = enabled && i === 0 ? "showing" : "hidden"
        }
    }, [])

    useEffect(() => {
        syncTracks(captionsEnabled)
    }, [captionsEnabled, syncTracks])

    const failed = status === "error" || status === "unsupported"
    const showControls = controls !== false

    const togglePlay = useCallback(() => {
        const video = videoRef.current
        if (video === null || failed || !showControls) return
        if (video.paused || video.ended) {
            setPlaying(true)
            void video.play().catch(() => setPlaying(false))
        } else {
            video.pause()
            setPlaying(false)
        }
    }, [failed, showControls])

    const toggleMute = useCallback(() => {
        const video = videoRef.current
        if (video === null || failed) return
        const next = !isMuted
        video.muted = next
        setMuted(next)
    }, [failed, isMuted])

    const toggleCaptions = useCallback(() => {
        if (!hasTracks || failed) return
        setCaptionsEnabled((prev) => !prev)
    }, [failed, hasTracks])

    const seekTo = useCallback(
        (seconds: number) => {
            const video = videoRef.current
            if (video === null || failed) return
            const clamped = Math.max(0, duration > 0 ? Math.min(duration, seconds) : seconds)
            video.currentTime = clamped
            setCurrentTime(clamped)
        },
        [duration, failed],
    )

    const handleSliderChange = useCallback(
        (next: SliderValue) => {
            const value = typeof next === "number" ? next : (next[0] ?? 0)
            seekTo(value)
        },
        [seekTo],
    )

    const handleRateChange = useCallback(
        (rate: number) => {
            const video = videoRef.current
            if (video !== null) video.playbackRate = rate
            setPlaybackRate(rate)
        },
        [],
    )

    const showRates = showControls && rates !== undefined && rates.length > 1
    const showChapters = showControls && chapters !== undefined && chapters.length > 0

    return (
        <div
            ref={rootRef}
            className="starci-core-video-root"
            data-component="Video"
            data-tier="branch"
            data-contract="A11Y-1 A11Y-2 STATE-1 STATE-2 MOTION-1 MOTION-2"
            data-grammar-video-ratio={ratio}
            data-grammar-video-status={status}
            data-grammar-video-controls={showControls ? "true" : "false"}
            data-grammar-video-playing={isPlaying ? "true" : "false"}
            data-grammar-video-muted={isMuted ? "true" : "false"}
            data-grammar-video-captions={captionsEnabled ? "true" : "false"}
            data-grammar-video-attached={isNear ? "true" : "false"}
            {...(playback === null ? {} : { "data-grammar-video-playback": playback })}
            {...assetSlotAttributes(assetSlot)}
        >
            <div
                className="starci-core-video-frame"
                data-grammar-video-ratio={ratio}
                onClick={showControls ? togglePlay : undefined}
            >
                <video
                    ref={videoRef}
                    className="starci-core-video"
                    aria-label={title}
                    title={title}
                    loop={loop}
                    muted={isMuted}
                    playsInline
                    preload={isNear ? "metadata" : "none"}
                    {...(posterUrl === null ? {} : { poster: posterUrl })}
                    {...(crossOrigin === undefined ? {} : { crossOrigin })}
                    onLoadedMetadata={(event) => {
                        const target = event.currentTarget
                        if (Number.isFinite(target.duration)) setDuration(target.duration)
                        target.playbackRate = playbackRate
                        syncTracks(captionsEnabled)
                    }}
                    onLoadedData={() => setStatus("ready")}
                    onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
                    onError={() => setStatus("error")}
                >
                    {tracks?.map((track) => {
                        const trackUrl = urlOf(track)
                        return trackUrl === null ? null : (
                            <track
                                key={`${track.kind ?? "captions"}-${track.srcLang ?? ""}-${trackUrl}`}
                                kind={track.kind ?? "captions"}
                                src={trackUrl}
                                label={track.label}
                                {...(track.srcLang === undefined ? {} : { srcLang: track.srcLang })}
                                {...(track.isDefault === true ? { default: true } : {})}
                            />
                        )
                    })}
                </video>
                {showControls && !isPlaying && !failed && status !== "loading" ? (
                    <span className="starci-core-video-poster-cue" aria-hidden="true">
                        <HeroPlay className="starci-core-video-poster-glyph" aria-hidden="true" />
                    </span>
                ) : null}
                {status === "loading" ? (
                    <HeroSkeleton
                        animationType="shimmer"
                        aria-hidden="true"
                        className="starci-core-skeleton starci-core-video-skeleton"
                        data-contract="STATE-2 MOTION-2"
                    />
                ) : null}
                {failed ? (
                    <div className="starci-core-video-notice" role="status" data-grammar-video-notice={status}>
                        {status === "error" ? (
                            <HeroExclamationTriangle className="starci-core-video-glyph" aria-hidden="true" />
                        ) : (
                            <HeroNoSymbol className="starci-core-video-glyph" aria-hidden="true" />
                        )}
                        <span className="starci-core-video-notice-text">
                            {status === "error" ? words.error : words.unsupported}
                        </span>
                    </div>
                ) : null}
            </div>

            {showControls ? (
                <div className="starci-core-video-controls" role="group" aria-label={title}>
                    <IconButton
                        source={isPlaying ? HeroPause : HeroPlay}
                        label={isPlaying ? words.pause : words.play}
                        variant="border"
                        isDisabled={failed}
                        onPress={togglePlay}
                    />
                    <span className="starci-core-video-time">
                        {`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`}
                    </span>
                    <div className="starci-core-video-seek">
                        <Slider
                            label={words.seek}
                            isLabelHidden
                            minValue={0}
                            maxValue={duration > 0 ? duration : 100}
                            step={0.1}
                            value={duration > 0 ? currentTime : 0}
                            isDisabled={failed || duration <= 0}
                            onValueChange={handleSliderChange}
                        />
                    </div>
                    <IconButton
                        source={isMuted ? HeroSpeakerXMark : HeroSpeakerWave}
                        label={isMuted ? words.unmute : words.mute}
                        variant="link"
                        isActive={isMuted}
                        isDisabled={failed}
                        onPress={toggleMute}
                    />
                    {hasTracks ? (
                        <IconButton
                            source={HeroCaptions}
                            label={captionsEnabled ? words.captionsOff : words.captionsOn}
                            variant="link"
                            isActive={captionsEnabled}
                            isDisabled={failed}
                            onPress={toggleCaptions}
                        />
                    ) : null}
                    {showRates ? (
                        <div className="starci-core-video-rates" role="radiogroup" aria-label={words.playbackRate}>
                            {rates.map((rate) => {
                                const active = rate === playbackRate
                                return (
                                    <button
                                        key={rate}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        disabled={failed}
                                        className="starci-core-video-rate"
                                        data-active={active ? "true" : undefined}
                                        onClick={() => handleRateChange(rate)}
                                    >
                                        {`${String(rate)}×`}
                                    </button>
                                )
                            })}
                        </div>
                    ) : null}
                </div>
            ) : null}

            {showChapters ? (
                <div className="starci-core-video-chapters" role="group" aria-label={words.chapters}>
                    {chapters.map((chapter, index) => {
                        const { progress, isActive } = chapterProgressOf(chapters, index, currentTime, duration)
                        const fillStyle: ChapterFillStyle = { "--_chapter-progress": `${String(Math.round(progress * 100))}%` }
                        return (
                            <button
                                key={chapter.id}
                                type="button"
                                disabled={failed}
                                aria-current={isActive ? "step" : undefined}
                                className="starci-core-video-chapter"
                                data-active={isActive ? "true" : undefined}
                                onClick={() => seekTo(chapter.startSeconds)}
                            >
                                <span className="starci-core-video-chapter-track" aria-hidden="true">
                                    <span className="starci-core-video-chapter-fill" style={fillStyle} />
                                </span>
                                <span className="starci-core-video-chapter-label">
                                    <span className="starci-core-video-chapter-index">{index + 1}</span>
                                    <span>{chapter.label}</span>
                                </span>
                            </button>
                        )
                    })}
                </div>
            ) : null}

            {caption !== undefined && caption !== "" ? (
                <p className="starci-core-video-caption">{caption}</p>
            ) : null}
        </div>
    )
}

export const Video = withRegionGeometry(VideoInner)
