"use client"

import { useId, useState, type ReactNode } from "react"
import { fieldStateAttributes, FieldSkeletonScope, StaticFieldError, isFieldInvalid, type FieldControlProps } from "../../leaf/Field/index.js"
import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"
import { Button } from "../../leaf/Button/index.js"
import { Progress } from "../../leaf/Progress/index.js"
import { HeroArrowUpTray, HeroPhoto } from "../../leaf/Icon/heroicons.js"

/** The words of a one-image frame; English by default, the app passes its own (any subset). */
export type FileDropzoneImageLabels = {
    /** The only words on a touch phone, where nothing is dragged. */
    readonly choose: string
    /** Under the frame while a file is over it. */
    readonly drop: string
    /** The pill on a finished picture: pressing the frame picks another. */
    readonly change: string
    readonly uploading: (percent: number) => string
    readonly retry: string
}

export const DEFAULT_FILE_DROPZONE_IMAGE_LABELS: FileDropzoneImageLabels = Object.freeze({
    choose: "Choose an image",
    drop: "Drop it here",
    change: "Change",
    uploading: (percent: number) => `Uploading ${percent}%`,
    retry: "Try again",
})

/** The one picture a `FileDropzone` holds (a logo, an avatar, a cover): the frame itself is the drop target. */
export type FileDropzoneImage = {
    /** The picture now: the stored one, or an object URL the app made for the file it is uploading. */
    readonly src?: string | null
    /** Names the picture for assistive technology. */
    readonly alt: string
    /** The side of the frame: `md` (default, 144) for the picture a form is about, `sm` (96) for an optional one beside other fields (a group's photo in a dialog). */
    readonly size?: "sm" | "md"
    /** 0 to 100 while the app uploads; picking is blocked meanwhile. Leave it out when nothing is uploading. */
    readonly progress?: number
    /** Sends the failed upload again; the button shows while the field is invalid (`errorMessage`). */
    readonly onRetry?: () => void
    readonly labels?: Partial<FileDropzoneImageLabels>
}

type FileDropzoneShape =
    | {
        /** One image: the frame is the drop target, the picture its content. `prompt` stands under it, `accept` defaults to `image/*`. */
        readonly image: FileDropzoneImage
        readonly multiple?: never
        readonly hideFileList?: never
        readonly icon?: never
    }
    | {
        readonly image?: never
        readonly multiple?: boolean
        /** Decorative glyph above the prompt. */
        readonly icon?: ReactNode
        /** Hides the list of chosen file names under the target. */
        readonly hideFileList?: boolean
    }

export type FileDropzoneProps = NoChildren & FieldControlProps & FileDropzoneShape & {
    readonly id?: string
    /** Native `accept` list, e.g. `image/*,.pdf`. A hint to the picker, not a security check. */
    readonly accept?: string
    /** The files now in the input. Upload, size checks and previews are the app's. */
    readonly onFilesChange?: (files: Array<File>) => void
    /** Copy inside the drop target. The words are the app's. */
    readonly prompt: ReactNode
    /**
     * Unresolved content: the label, the drop target and the description are inert Skeleton shapes. A region that is loading (`Section`,
     * `PaneSection`, a card) tells it so; a region's flag wins only when this is not set.
     */
    readonly isLoading?: boolean
}

/**
 * A native file input stretched over a drop target.
 *
 * The browser owns picking, keyboard activation, the "choose file" announcement and dropping (a
 * file dropped on a file input is a native change), so the files land in the real input and submit
 * with the form. Grammar adds only the drag-over state, the field anatomy, and the chosen names; with `image`, the frame draws the
 * picture and its states (idle, drag over, uploading, done, failed, disabled). The upload is the app's.
 * Use for one picture (`image`) or files sent with the form's own submit; not for files the app uploads with progress: `Dropzone` of `core/ext/dropzone`.
 */
export const FileDropzone = ({ isLoading: own, ...props }: FileDropzoneProps) => {
    const isLoading = useIsLoading(own)
    return isLoading
        ? <FieldSkeletonScope component="FileDropzone" field={props} control={{ kind: "zone", frame: props.image === undefined ? false : props.image.size ?? "md" }} />
        : <FileDropzoneControl {...props} />
}

const FileDropzoneControl = ({
    id: idProp,
    accept: acceptProp,
    multiple = false,
    image,
    onFilesChange,
    prompt,
    icon,
    hideFileList = false,
    label,
    isLabelHidden,
    description,
    errorMessage,
    isInvalid,
    isRequired,
    isDisabled,
    isReadOnly,
    name,
}: Omit<FileDropzoneProps, "isLoading">) => {
    const generated = useId().replaceAll(":", "")
    const id = idProp ?? `file${generated}`
    const [isDragging, setIsDragging] = useState(false)
    const [files, setFiles] = useState<Array<File>>([])
    const invalid = isFieldInvalid({ isInvalid, errorMessage })
    const isUploading = image?.progress !== undefined && !invalid
    const blocked = isDisabled === true || isReadOnly === true || isUploading
    const accept = acceptProp ?? (image === undefined ? undefined : "image/*")
    const words = { ...DEFAULT_FILE_DROPZONE_IMAGE_LABELS, ...image?.labels }
    const percent = Math.round(Math.min(100, Math.max(0, image?.progress ?? 0)))
    const hasPicture = typeof image?.src === "string" && image.src !== ""
    const isSmall = image?.size === "sm"
    const imageState = invalid ? "failed" : isUploading ? "uploading" : isDragging ? "over" : hasPicture ? "done" : "idle"
    // The words already stand on the frame ("choose"): the caption keeps them for a screen reader and does not print them twice.
    const promptIsChoose = !isSmall && imageState === "idle" && !blocked && prompt === words.choose
    const captionId = image === undefined ? undefined : `${id}-state`
    const descriptionId = description == null ? undefined : `${id}-description`
    const errorId = invalid && errorMessage != null ? `${id}-error` : undefined
    const describedBy = [captionId, descriptionId, errorId].filter((part) => part !== undefined).join(" ")

    return (
        <div
            data-tier="branch"
            data-component="FileDropzone"
            className="starci-core-field starci-core-file-dropzone"
            {...fieldStateAttributes({ isInvalid: invalid, isDisabled, isReadOnly, isRequired })}
            {...(image === undefined ? {} : { "data-grammar-dropzone-image": imageState, "data-grammar-dropzone-size": image.size ?? "md" })}
        >
            <label
                htmlFor={id}
                className={isLabelHidden === true ? "starci-core-field-label starci-core-form-label--screen-reader" : "starci-core-field-label"}
                data-grammar-field-label="true"
                data-required={isRequired === true ? "true" : undefined}
            >
                {label}
                {isRequired === true ? <span aria-hidden="true" className="starci-core-field-required">*</span> : null}
            </label>
            <div
                className="starci-core-file-dropzone-target"
                data-grammar-field-control="true"
                data-grammar-drag={isDragging ? "over" : "idle"}
                onDragEnter={() => { if (!blocked) setIsDragging(true) }}
                onDragOver={(event) => { if (blocked) event.preventDefault() }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => {
                    setIsDragging(false)
                    if (blocked) event.preventDefault()
                }}
            >
                <input
                    id={id}
                    type="file"
                    className="starci-core-file-dropzone-input"
                    {...(accept === undefined ? {} : { accept })}
                    {...(name === undefined ? {} : { name })}
                    multiple={multiple}
                    disabled={isDisabled === true}
                    required={isRequired === true}
                    aria-readonly={isReadOnly === true ? true : undefined}
                    {...(isUploading ? { "aria-busy": true } : {})}
                    {...(invalid ? { "aria-invalid": true } : {})}
                    {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
                    onClick={(event) => { if (isReadOnly === true || isUploading) event.preventDefault() }}
                    onChange={(event) => {
                        const next = Array.from(event.currentTarget.files ?? [])
                        setFiles(next)
                        onFilesChange?.(next)
                    }}
                />
                {image === undefined ? (
                    <span className="starci-core-file-dropzone-prompt">
                        {icon == null ? null : <span aria-hidden="true" className="starci-core-file-dropzone-icon">{icon}</span>}
                        <span>{prompt}</span>
                    </span>
                ) : (
                    <>
                        {hasPicture ? <img className="starci-core-file-dropzone-preview" src={image.src ?? ""} alt={image.alt} /> : null}
                        {hasPicture && imageState !== "over" ? null : (
                            <span aria-hidden="true" className="starci-core-file-dropzone-icon">
                                {imageState === "over" || imageState === "uploading" ? <HeroArrowUpTray /> : <HeroPhoto />}
                            </span>
                        )}
                        {isUploading ? (
                            <span className="starci-core-file-dropzone-progress">
                                <Progress label={words.uploading(percent)} value={percent} tone="foreground" />
                            </span>
                        ) : null}
                        {/* The frame says it can be pressed: "change" on a picture, "choose" on an empty frame. A small frame has no room for the words: the caption beside it says them. */}
                        {!isSmall && (imageState === "done" || imageState === "idle" || imageState === "failed") && !blocked
                            ? <span aria-hidden="true" className="starci-core-file-dropzone-change">{hasPicture ? words.change : words.choose}</span>
                            : null}
                    </>
                )}
            </div>
            {captionId === undefined ? null : (
                <span id={captionId} className="starci-core-file-dropzone-caption">
                    {imageState === "over" ? words.drop : imageState === "uploading" ? words.uploading(percent) : isDisabled === true || isReadOnly === true ? prompt : (
                        <>
                            <span data-grammar-pointer="fine" {...(promptIsChoose ? { className: "starci-core-visually-hidden" } : {})}>{prompt}</span>
                            <span data-grammar-pointer="coarse" {...(isSmall ? {} : { className: "starci-core-visually-hidden" })}>{isSmall && hasPicture ? words.change : words.choose}</span>
                        </>
                    )}
                </span>
            )}
            {descriptionId === undefined ? null : (
                <span id={descriptionId} className="starci-core-field-description" data-grammar-field-description="true">{description}</span>
            )}
            {hideFileList || image !== undefined || files.length === 0 ? null : (
                <ul className="starci-core-file-dropzone-files" data-grammar-file-list="true" aria-live="polite">
                    {files.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}
                </ul>
            )}
            {errorId === undefined ? null : (
                <StaticFieldError id={errorId}>{errorMessage}</StaticFieldError>
            )}
            {image?.onRetry === undefined || !invalid || isDisabled === true ? null : (
                <span className="starci-core-file-dropzone-retry"><Button variant="border" onPress={image.onRetry}>{words.retry}</Button></span>
            )}
        </div>
    )
}
