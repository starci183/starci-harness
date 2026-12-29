import { Link, Page } from "@starci/grammar/common"
import { SignInForm } from "@/components/blocks/SignInForm"
import { SignOutButton } from "@/components/blocks/SignOutButton"
import { TaskList } from "@/components/blocks/TaskList"

/** Copy and links rendered by the home page. */
export interface AppHomePageContent {
    readonly title: string
    readonly signupLabel: string
    readonly signupHref: string
    readonly forgotLabel: string
    readonly forgotHref: string
}

/** Props for the home page: its title and the two doors beside the sign-in form. */
export type AppHomePageBaseProps = {
    readonly props: AppHomePageContent
}

/** Keeps the account links available while the signed-in reader's task list loads. */
export const AppHomePageBase = (props: AppHomePageBaseProps) => (
    <Page measure="reading" header={{ title: props.props.title, breadcrumbs: "root" }}>
        <SignInForm />
        <TaskList />
        <Link href={props.props.signupHref}>{props.props.signupLabel}</Link>
        <Link href={props.props.forgotHref}>{props.props.forgotLabel}</Link>
        <SignOutButton />
    </Page>
)
