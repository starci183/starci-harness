// sign-up.mts - how a person signs up with email and password (hfs.json `sides.be.signUp`, contexts/code/be/api-auth/sign-up.yaml): `mail`, the default,
// where a mail confirms the address before the first sign-in and also resets a forgotten password; or `direct`, where the sign-up signs the person in at
// once and no mail is sent. A back end that declares none signs up by mail.

/** The ways to sign up a back end may declare. */
export const SIGN_UP_MODES = Object.freeze(['mail', 'direct'] as const);
/** One way to sign up. */
export type SignUpMode = (typeof SIGN_UP_MODES)[number];
/** The way of a back end that declares none. */
export const DEFAULT_SIGN_UP: SignUpMode = 'mail';

/** The conditions a slot of the manifest may name for it (`managedFilesWhen`, `requiredWhen`), each by the way it stands for. */
export const SIGN_UP_FACTS: Readonly<Record<string, SignUpMode>> = Object.freeze({ 'sign-up-mail': 'mail', 'sign-up-direct': 'direct' });

/** The way to sign up a back-end side (of hfs.json or of a resolved view) declares, else the default. */
export const signUpOf = (side: { signUp?: unknown } | null | undefined): SignUpMode => (side?.signUp === 'direct' ? 'direct' : DEFAULT_SIGN_UP);

/** Whether a sign-up condition holds for a side; an unknown name never does. */
export const signUpFactHolds = (fact: string, side: { signUp?: unknown } | null | undefined): boolean => SIGN_UP_FACTS[fact] === signUpOf(side);

/** What is wrong with the `signUp` of one side of a declaration. */
export function signUpProblems(side: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (side !== 'be') return [`sides.${side}.signUp belongs to the be side`];
  return (SIGN_UP_MODES as readonly unknown[]).includes(value) ? [] : [`sides.be.signUp must be one of ${SIGN_UP_MODES.join(', ')} (absent means ${DEFAULT_SIGN_UP})`];
}
