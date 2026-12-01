"use client"

import { Button } from "../../leaf/Button/index.js"
import { Divider } from "../../leaf/Divider/index.js"
import type { BrandMarkName } from "../../leaf/BrandMark/index.js"
import type { NoChildren } from "../../tier.js"

/** One provider the deployment offers: the id handed back on press and the app's label ("Tiếp tục với Google"). `google` and `github` carry their logo. */
export type SocialSignInProvider = {
    readonly id: "google" | "github" | (string & {})
    readonly label: string
}

export type SocialSignInProps = NoChildren & {
    /** The providers in the order they stand (Google, then GitHub). */
    readonly providers: ReadonlyArray<SocialSignInProvider>
    /** The word that divides the provider buttons from the credential form ("hoặc"), in the app's language. */
    readonly dividerLabel: string
    /** The provider the browser is leaving for, or undefined; every button is disabled while one is pending. */
    readonly pendingId?: string | undefined
    /** The label the pending button shows in place of its own; it names the provider ("Đang chuyển sang Google…"). */
    readonly pendingLabel: string
    readonly isDisabled?: boolean
    readonly onChoose: (id: string) => void
}

const isBrand = (id: string): id is BrandMarkName => id === "google" || id === "github"

/**
 * COMPOSITE - `SocialSignIn`: sign in with an identity provider, the one block every app uses. A full-width border `Button` per provider with the provider's
 * logo at its start (`startBrand`: Google's four-colour "G", GitHub's monochrome mark) and the app's label; the pressed provider shows a spinner and the app's
 * `pendingLabel`, and every button is disabled while one is pending; then the labelled divider that leads to the credential form. All words come from the app.
 * Contract: MEASURE-2 (fill buttons), A11Y-2 (the logo is silent; the label names the provider).
 */
export const SocialSignIn = ({ providers, dividerLabel, pendingId, pendingLabel, isDisabled = false, onChoose }: SocialSignInProps) => (
    <div className="starci-core-social-sign-in" data-component="SocialSignIn" data-tier="composite" data-contract="MEASURE-2 A11Y-2">
        {providers.map((provider) => {
            const isPending = pendingId === provider.id
            return (
                <Button
                    key={provider.id}
                    variant="border"
                    width="fill"
                    isPending={isPending}
                    isDisabled={isDisabled || pendingId !== undefined}
                    onPress={() => onChoose(provider.id)}
                    {...(isBrand(provider.id) ? { startBrand: provider.id } : {})}
                >
                    {isPending ? pendingLabel : provider.label}
                </Button>
            )
        })}
        <Divider label={dividerLabel} />
    </div>
)
