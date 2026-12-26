"use client"

import { useTranslations } from "next-intl"
import { useRetrySession, useSession, useSignIn, type SignInFailure } from "@/hooks/auth"
import { SignInFormBase } from "./component"

interface SignInCredentials {
    readonly email: string
    readonly password: string
}

/** The fields of the submitted form, or undefined when one is missing. */
const credentialsOf = (input: FormData): SignInCredentials | undefined => {
    const email = input.get("email")
    const password = input.get("password")
    return typeof email === "string" && typeof password === "string" ? { email, password } : undefined
}

/**
 * The sign-in form of a signed-out reader, of one whose session nobody could be asked about (the form stays usable then, under a
 * notice with a retry) and of one whose first answer is late. The session effect moves the reader to signed in on success.
 */
export const SignInForm = () => {
    const session = useSession()
    const t = useTranslations("app.signIn")
    const { failure, pending, signIn, reject } = useSignIn()
    const { pending: retrying, retry } = useRetrySession()
    const isUnreachable = session.unreachable === true
    if (session.status === "signed-in" || (session.status === "unknown" && !isUnreachable && session.isLate !== true))
        return null
    const failureMessages = {
        refused: t("refused"),
        invalid: t("invalid"),
        unavailable: t("unavailable"),
    } satisfies Record<SignInFailure, string>
    const submit = (input: FormData) => {
        const credentials = credentialsOf(input)
        if (credentials === undefined) reject()
        else signIn(credentials.email, credentials.password)
    }
    return (
        <SignInFormBase
            props={{
                title: t("title"),
                emailLabel: t("email"),
                passwordLabel: t("password"),
                submitLabel: pending ? t("working") : t("submit"),
                pending,
                errorMessage: failure === undefined ? undefined : failureMessages[failure],
                ...(isUnreachable
                    ? { unreachable: { message: t("unreachable"), retryLabel: t("retry"), pending: retrying } }
                    : {}),
            }}
            on={{ submit, retry }}
        />
    )
}
