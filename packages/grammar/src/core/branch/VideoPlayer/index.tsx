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
} from "../../leaf/Video/playback.js"
import type { VideoLabels, VideoRatio, VideoStatus, VideoTrack } from "../../leaf/Video/index.js"
import { IconButton } from "../../leaf/IconButton/index.js"
import { Slider, type SliderValue } from "../../leaf/Slider/index.js"
import { HeroExclamationTriangle, HeroNoSymbol } from "../../leaf/Icon/heroicons.js"
import { HeroCaptions, HeroPause, HeroPlay, HeroSpeakerWave, HeroSpeakerXMark } from "./glyphs.js"
import type { NoChildren } from "../../tier.js"

/** One named chapter along the video timeline. */
export type VideoPlayerChapter = {
    readonly id: string
    readonly label: string
    /** Start time in seconds (`>= 0`). */
    readonly startSeconds: number
}

/** Accessible names and status copy for VideoPlayer; defaults to English. */
export type VideoPlayerLabels = VideoLabels & {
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

export type VideoPlayerProps = NoChildren & AssetSlotProps & {
    /** Accessible name of the player. */
    readonly title: string
    /** Media sources in order of preference (MP4, WebM, Ogg, HLS, DASH). */
    readonly sources: readonly VideoSource[]
    /** Poster image shown before playback starts. */
    readonly poster?: MediaSourceRef
    /** Aspect ratio of the stage. Default `"16:9"`. */
    readonly ratio?: VideoRatio
    /** WebVTT captions or subtitles tracks; when non-empty, a captions toggle appears in the controls bar. */
    readonly tracks?: readonly VideoTrack[]
    /** Named chapters along the timeline; pressing a chapter jumps to `startSeconds`. */
    readonly chapters?: readonly VideoPlayerChapter[]
    /** Playback speeds offered in the controls bar (e.g. `[1, 1.5, 2]`); shown when two or more speeds are listed. */
    readonly rates?: readonly number[]
    /** Starts playing muted and inline (skipped under reduced motion). */
    readonly autoPlay?: boolean
    /** Loops playback when the video ends. */
    readonly loop?: boolean
    /** `"lazy"` (default) defers loading until near the viewport; `"eager"` attaches immediately. */
    readonly loading?: "lazy" | "eager"
    /** Cross-origin policy for streams and WebVTT tracks. */
    readonly crossOrigin?: "anonymous" | "use-credentials"
    /** Optional caption or note rendered beneath the player. */
    readonly caption?: string
    /** Accessible labels and status copy; defaults to English. */
    readonly labels?: VideoPlayerLabels
    /** Unresolved video record: renders the ready box under a shimmer. */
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
    chapters: readonly VideoPlayerChapter[],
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
 * Interactive video player with Grammar-owned play/pause, seek scrubber, mute, WebVTT captions,
 * playback speed, chapter navigation and poster controls. Reuses the Video leaf's native/HLS/DASH
 * playback resolution without duplicating media attachment logic.
 */
const VideoPlayerInner = ({
    title,
    sources,
    poster,
    ratio = "16:9",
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
}: VideoPlayerProps) => {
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
            if (source.staticsKey !== undefined && urlOf(source) === null) reportUnresolvedStatics("VideoPlayer", source)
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

    const togglePlay = useCallback(() => {
        const video = videoRef.current
        if (video === null || failed) return
        if (video.paused || video.ended) {
            setPlaying(true)
            void video.play().catch(() => setPlaying(false))
        } else {
            video.pause()
            setPlaying(false)
        }
    }, [failed])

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

    const showRates = rates !== undefined && rates.length > 1
    const showChapters = chapters !== undefined && chapters.length > 0

    return (
        <div
            ref={rootRef}
            className="starci-core-video-player"
            data-component="VideoPlayer"
            data-tier="branch"
            data-contract="A11Y-1 A11Y-2 STATE-1 STATE-2 MOTION-1 MOTION-2"
            data-grammar-video-player-status={status}
            data-grammar-video-player-playing={isPlaying ? "true" : "false"}
            data-grammar-video-player-muted={isMuted ? "true" : "false"}
            data-grammar-video-player-captions={captionsEnabled ? "true" : "false"}
            data-grammar-video-attached={isNear ? "true" : "false"}
            {...(playback === null ? {} : { "data-grammar-video-playback": playback })}
            {...assetSlotAttributes(assetSlot)}
        >
            <div
                className="starci-core-video-player-stage"
                data-grammar-video-ratio={ratio}
                onClick={togglePlay}
            >
                <video
                    ref={videoRef}
                    className="starci-core-video-player-media"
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
                {!isPlaying && !failed && status !== "loading" ? (
                    <span className="starci-core-video-player-poster-cue" aria-hidden="true">
                        <HeroPlay className="starci-core-video-player-poster-glyph" aria-hidden="true" />
                    </span>
                ) : null}
                {status === "loading" ? (
                    <HeroSkeleton
                        animationType="shimmer"
                        aria-hidden="true"
                        className="starci-core-skeleton starci-core-video-player-skeleton"
                        data-contract="STATE-2 MOTION-2"
                    />
                ) : null}
                {failed ? (
                    <div className="starci-core-video-player-notice" role="status" data-grammar-video-notice={status}>
                        {status === "error" ? (
                            <HeroExclamationTriangle className="starci-core-video-player-notice-glyph" aria-hidden="true" />
                        ) : (
                            <HeroNoSymbol className="starci-core-video-player-notice-glyph" aria-hidden="true" />
                        )}
                        <span className="starci-core-video-player-notice-text">
                            {status === "error" ? words.error : words.unsupported}
                        </span>
                    </div>
                ) : null}
            </div>

            <div className="starci-core-video-player-controls" role="group" aria-label={title}>
                <IconButton
                    source={isPlaying ? HeroPause : HeroPlay}
                    label={isPlaying ? words.pause : words.play}
                    variant="border"
                    isDisabled={failed}
                    onPress={togglePlay}
                />
                <span className="starci-core-video-player-time">
                    {`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`}
                </span>
                <div className="starci-core-video-player-seek">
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
                    <div className="starci-core-video-player-rates" role="radiogroup" aria-label={words.playbackRate}>
                        {rates.map((rate) => {
                            const active = rate === playbackRate
                            return (
                                <button
                                    key={rate}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={failed}
                                    className="starci-core-video-player-rate"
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

            {showChapters ? (
                <div className="starci-core-video-player-chapters" role="group" aria-label={words.chapters}>
                    {chapters.map((chapter, index) => {
                        const { progress, isActive } = chapterProgressOf(chapters, index, currentTime, duration)
                        const fillStyle: ChapterFillStyle = { "--_chapter-progress": `${String(Math.round(progress * 100))}%` }
                        return (
                            <button
                                key={chapter.id}
                                type="button"
                                disabled={failed}
                                aria-current={isActive ? "step" : undefined}
                                className="starci-core-video-player-chapter"
                                data-active={isActive ? "true" : undefined}
                                onClick={() => seekTo(chapter.startSeconds)}
                            >
                                <span className="starci-core-video-player-chapter-track" aria-hidden="true">
                                    <span className="starci-core-video-player-chapter-fill" style={fillStyle} />
                                </span>
                                <span className="starci-core-video-player-chapter-label">
                                    <span className="starci-core-video-player-chapter-index">{index + 1}</span>
                                    <span>{chapter.label}</span>
                                </span>
                            </button>
                        )
                    })}
                </div>
            ) : null}

            {caption !== undefined && caption !== "" ? (
                <p className="starci-core-video-player-caption">{caption}</p>
            ) : null}
        </div>
    )
}

export const VideoPlayer = withRegionGeometry(VideoPlayerInner)
