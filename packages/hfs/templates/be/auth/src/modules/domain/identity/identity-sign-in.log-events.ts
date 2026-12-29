// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
/** Log events of the sign-in decisions of identity; a line names an account by id, never by address, password or token. */
export enum IdentitySignInLogEvent {
    /** A first Google sign-in created an account. */
    AccountCreated = "identity.sign_in.account_created",
    // {{#signUpDirect}}
    /** A verified external sign-in took over an account whose address was never proven: its password, sessions and other credentials ended. */
    AccountReclaimed = "identity.sign_in.account_reclaimed",
    // {{/signUpDirect}}
}
