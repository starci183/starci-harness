// Overlay and feedback renderers added to the Common contract (conflict-free component-lane layout).
// Every overlay portals into the nearest `.grammar-common-root`, so each visual family's scope still
// applies to it; see `src/core/overlayScope.tsx`.
import { AlertDialog } from "../core/frame/AlertDialog/index.js"
import { CaretMenu } from "../core/branch/CaretMenu/index.js"
import { Dialog } from "../core/frame/Dialog/index.js"
import { Drawer } from "../core/frame/Drawer/index.js"
import { DropdownMenu } from "../core/branch/DropdownMenu/index.js"
import { Popover } from "../core/frame/Popover/index.js"
import { SelectionToolbar } from "../core/branch/SelectionToolbar/index.js"
import { Toast, Toaster } from "../core/composite/Toast/index.js"
import { ToastStack } from "../core/composite/ToastStack/index.js"
import { Alert } from "../core/composite/Alert/index.js"
import { Kbd } from "../core/leaf/Kbd/index.js"
import { Meter } from "../core/leaf/Meter/index.js"
import { ProgressCircle } from "../core/leaf/ProgressCircle/index.js"
import { Skeleton } from "../core/leaf/Skeleton/index.js"
import { Spinner } from "../core/leaf/Spinner/index.js"
import { TypingDots } from "../core/leaf/TypingDots/index.js"

export { AlertDialog, type AlertDialogProps } from "../core/frame/AlertDialog/index.js"
export { Dialog, type DialogPresentation, type DialogProps, type DialogSize, type OverlayFooter } from "../core/frame/Dialog/index.js"
export { Drawer, type DrawerPlacement, type DrawerProps } from "../core/frame/Drawer/index.js"
export {
    DropdownMenu,
    type DropdownMenuEntry,
    type DropdownMenuItem,
    type DropdownMenuItemTone,
    type DropdownMenuPlacement,
    type DropdownMenuProps,
    type DropdownMenuSection,
    type DropdownMenuSwitch,
    type DropdownMenuSelection,
} from "../core/branch/DropdownMenu/index.js"
export { Popover, type PopoverPlacement, type PopoverProps, type PopoverSize } from "../core/frame/Popover/index.js"
export {
    DEFAULT_TOAST_TIMEOUT,
    Toast,
    Toaster,
    createToastQueue,
    toastQueue,
    toastTimeoutFor,
    type ToastAction,
    type ToasterPlacement,
    type ToasterProps,
    type ToastOptions,
    type ToastProps,
    type ToastQueue,
    type ToastRecord,
} from "../core/composite/Toast/index.js"
export {
    TOAST_STACK_TIMEOUT,
    ToastStack,
    stackToast,
    type ToastStackAction,
    type ToastStackOptions,
    type ToastStackPlacement,
    type ToastStackProps,
} from "../core/composite/ToastStack/index.js"
export { Alert, type AlertAction, type AlertActionItem, type AlertKind, type AlertPress, type AlertProps, type AlertSecondaryAction, type AlertUrgency } from "../core/composite/Alert/index.js"
export { KBD_NAMED_KEYS, Kbd, type KbdNamedKey, type KbdProps } from "../core/leaf/Kbd/index.js"
export { Meter, type MeterProps, type MeterSegments, type MeterSize, type MeterTone } from "../core/leaf/Meter/index.js"
export { BackToTop, type BackToTopProps } from "../core/branch/BackToTop/index.js"
export { ProgressCircle, type ProgressCircleProps, type ProgressCircleSize } from "../core/leaf/ProgressCircle/index.js"
export { Skeleton, type SkeletonProps, type SkeletonRadius, type SkeletonRatio, type SkeletonShape, type SkeletonSize } from "../core/leaf/Skeleton/index.js"
export { Spinner, type SpinnerProps, type SpinnerSize, type SpinnerTone } from "../core/leaf/Spinner/index.js"
export { TypingDots, type TypingDotsProps } from "../core/leaf/TypingDots/index.js"
export { CaretMenu, type CaretMenuItem, type CaretMenuProps, type EditorAnchorRect } from "../core/branch/CaretMenu/index.js"
export { SelectionToolbar, type SelectionToolbarAction, type SelectionToolbarPrompt, type SelectionToolbarProps } from "../core/branch/SelectionToolbar/index.js"
export { GRAMMAR_ROOT_SELECTOR, resolveOverlayContainer, type OverlayOpenState } from "../core/overlayScope.js"

/** Overlay and feedback renderers merged into `COMMON_GRAMMAR_COMPONENTS`. */
export const COMMON_OVERLAYS_COMPONENTS = Object.freeze({
    Alert, AlertDialog, CaretMenu, Dialog, Drawer, DropdownMenu, Kbd, Meter, Popover,
    ProgressCircle, SelectionToolbar, Skeleton, Spinner, Toast, Toaster, ToastStack, TypingDots,
} as const)
