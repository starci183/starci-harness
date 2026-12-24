// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Column, Entity, PrimaryColumn } from "typeorm"

@Entity({ schema: "{{identitySchema}}", name: "identity_attempts" })
/** The attempts of one kind and address in one window, mapped from {{identitySchema}}.identity_attempts; the address is hashed in the key. */
export class IdentityAttemptEntity {
    /** The kind and the digest of the address. */
    @PrimaryColumn({ name: "key", type: "varchar", length: 128 })
    key!: string

    /** The attempts counted in the window. */
    @Column({ name: "hits", type: "integer" })
    hits!: number

    /** When the window ends; an attempt after it opens a fresh one. */
    @Column({ name: "reset_at", type: "timestamptz" })
    resetAt!: Date
}
