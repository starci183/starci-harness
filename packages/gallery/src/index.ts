// The pure side of @starci/gallery: the config an app writes (`defineGallery`), the shapes as data, the words.
export { defineGallery } from "./config.ts"
export type { GalleryAppConfig, GalleryConfig, GalleryUser } from "./config.ts"
export { SHAPE_KINDS, SHOT_SIZES } from "./shape.ts"
export type { Shape, ShapeDoc, ShapeKind, ShapeReview, ShapeStatus } from "./shape.ts"
export { kindOfFolder } from "./records.ts"
export { LABELS, capitalize, fill, galleryLocale } from "./labels.ts"
export type { Labels } from "./labels.ts"
