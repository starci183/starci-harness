// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Column, Entity, PrimaryColumn } from "typeorm"

@Entity({ schema: "{{identitySchema}}", name: "identity_sessions" })
/** One device session, mapped from {{identitySchema}}.identity_sessions of the baseline migration (the tables of @starci/auth). */
export class IdentitySessionEntity {
    /** The session id. */
    @PrimaryColumn({ name: "id", type: "uuid" })
    id!: string

    /** The account the session belongs to. */
    @Column({ name: "user_id", type: "uuid" })
    userId!: string

    /** When the session opened. */
    @Column({ name: "created_at", type: "timestamptz" })
    createdAt!: Date

    /** When the session last refreshed. */
    @Column({ name: "refreshed_at", type: "timestamptz" })
    refreshedAt!: Date

    /** The bounded user agent that opened the session. */
    @Column({ name: "user_agent", type: "text", nullable: true })
    userAgent!: string | null

    /** The caller address that opened the session. */
    @Column({ name: "ip", type: "text", nullable: true })
    ip!: string | null
}
