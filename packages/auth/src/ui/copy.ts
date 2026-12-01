import type { AuthBrand } from '../types';

/**
 * Every word the auth screens show. The defaults are plain and brand-neutral; the brand enters only through
 * `brand.name` / `brand.accountName`. A host overrides any entry (a vertical's tone, a translation).
 */
export interface AuthCopy {
  titleSignIn: string; titleCreate: string; titleTwoFactor: string; titleWelcomeBack: string; titleDeleted: string;
  intro: string;
  continueWithEmail: string; continueWithGoogle: string; continueWithApple: string;
  email: string; emailPlaceholder: string; name: string; namePlaceholder: string; password: string; passwordPlaceholder: string;
  magicLinkHint: string; sendMagicLink: string; usePassword: string; useMagicLink: string;
  signIn: string; createAccount: string; haveAccount: string; noAccount: string; forgotPassword: string; back: string;
  magicLinkSent(email: string): string; resetSent(email: string): string;
  signingIn: string; signedIn: string; linkFailedHome: string;
  deletedBody(date: string): string; restore: string; notNow: string;
  // two-factor
  codeSentTo(hint: string): string; codeFromApp: string; codeRecovery: string; codeLabel: string; recoveryLabel: string;
  continue: string; resend: string; resent: string; tryAnotherWay: string; preferApp: string; preferAppBody: string; troubleEmail: string;
  // password set-up
  setPassword: string; resetPassword: string; newPassword: string; newPasswordPlaceholder: string;
  confirmWithApp: string; setUpTwoStep: string; scanWithApp: string; key(secret: string): string; savePassword: string; linkMissingEmail: string;
  // manage account
  accountTitle: string; signInMethods: string; methodMagicLink: string; methodMagicLinkSub: string; methodPassword: string; methodPasswordSub: string;
  methodGoogle: string; methodApple: string; purchases: string; noPurchases: string; restorePurchases: string;
  security: string; securityOff: string; securityOnEmail: string; securityOnApp: string; securityRowOff: string; securityRowOnEmail: string; securityRowOnApp: string; securityRequired: string;
  turnOn: string; setUpApp: string; useEmailInstead: string; newRecoveryCodes: string; recoveryLeft(n: number): string; turnOff: string;
  signOutEverywhere: string; signOutEverywhereBody: string; cancel: string; done: string;
  turnOnBody(hint: string): string; scanBody: string; proveBody(hint: string): string; proveBodyApp: string;
  codesTitle: string; codesBody: string; copyCodes: string; codesSaved: string; copied: string; securityOnNow: string; securityOffNow: string; emailNow: string;
  deleteTitle: string; deleteBody(email: string): string; deleteConfirmPassword: string; deleteRecentHint: string; deleteSubmit: string; keepAccount: string;
  deleteReauth: string; signInAgain: string; deletedDone(date: string): string;
  signOut: string;
}

export function defaultCopy(brand: AuthBrand): AuthCopy {
  return {
    titleSignIn: 'Sign in', titleCreate: 'Create your account', titleTwoFactor: 'One more step', titleWelcomeBack: 'Welcome back', titleDeleted: 'Welcome back',
    intro: `Sign in with ${brand.accountName} to use ${brand.name} on every device.`,
    continueWithEmail: 'Continue with email', continueWithGoogle: 'Continue with Google', continueWithApple: 'Continue with Apple',
    email: 'Email', emailPlaceholder: 'you@example.com', name: 'Name', namePlaceholder: 'Your name', password: 'Password', passwordPlaceholder: '••••••••',
    magicLinkHint: 'No password needed. We email you a link, and opening it signs you in.',
    sendMagicLink: 'Email me a sign-in link', usePassword: 'Use a password instead', useMagicLink: 'Email me a sign-in link instead',
    signIn: 'Sign in', createAccount: 'Create account', haveAccount: 'I already have an account', noAccount: "I don't have an account yet",
    forgotPassword: 'Forgot password?', back: 'Back',
    magicLinkSent: (email) => `We emailed a sign-in link to ${email}. Open it on this device.`,
    resetSent: (email) => `If ${email} has an account, a link to set a new password is on its way.`,
    signingIn: 'Signing you in…', signedIn: 'Signed in', linkFailedHome: 'Back to sign in',
    deletedBody: (date) => `This account is scheduled for deletion on ${date}. Restore it to keep everything.`, restore: 'Restore my account', notNow: 'Not now',
    codeSentTo: (hint) => `We sent a code to ${hint}`, codeFromApp: 'Enter the 6-digit code from your authenticator app', codeRecovery: 'Enter one of your recovery codes',
    codeLabel: '6-digit code', recoveryLabel: 'Recovery code', continue: 'Continue', resend: 'Send me a new code', resent: 'We sent you a new code.',
    tryAnotherWay: 'Try another way', preferApp: 'Prefer to use an authenticator app?',
    preferAppBody: "Enter the code we emailed you first, then we'll set up your authenticator app.", troubleEmail: 'Having trouble? Email me a code instead',
    setPassword: 'Set your password', resetPassword: 'Reset your password', newPassword: 'New password', newPasswordPlaceholder: 'At least 8 characters',
    confirmWithApp: 'Enter a current code from your authenticator app to confirm it is you.', setUpTwoStep: 'Set up two-step sign-in',
    scanWithApp: 'Scan this with Google Authenticator, Authy, 1Password or similar, or type the key in by hand.', key: (s) => `Key: ${s}`,
    savePassword: 'Save password', linkMissingEmail: 'This link is missing its email address. Ask for a new one.',
    accountTitle: 'Account', signInMethods: 'Sign-in methods', methodMagicLink: 'Email sign-in link', methodMagicLinkSub: 'Always available through your email',
    methodPassword: 'Password', methodPasswordSub: 'Set or reset it by email', methodGoogle: 'Google', methodApple: 'Apple',
    purchases: 'Purchases', noPurchases: 'Nothing bought on this account yet.', restorePurchases: 'Restore purchases',
    security: 'Extra security', securityOff: 'Extra security: Off', securityOnEmail: 'Extra security: On, by email code', securityOnApp: 'Extra security: On, by authenticator app',
    securityRowOff: 'Off', securityRowOnEmail: 'On, by email code', securityRowOnApp: 'On, by authenticator app',
    securityRequired: 'Because this account has a purchase, an extra step is required when you sign in on a new device.',
    turnOn: 'Turn on extra security', setUpApp: 'Set up an authenticator app', useEmailInstead: 'Use email instead', newRecoveryCodes: 'Get new recovery codes',
    recoveryLeft: (n) => `${n} recovery codes left.`, turnOff: 'Turn off', signOutEverywhere: 'Sign out of all devices',
    signOutEverywhereBody: 'This signs you out on every device, including this one.', cancel: 'Cancel', done: 'Done',
    turnOnBody: (hint) => `We sent a code to ${hint}. Enter it to turn on extra security.`,
    scanBody: 'Scan this picture with your authenticator app, or type the key in by hand. Then enter the 6-digit code it shows.',
    proveBody: (hint) => `We sent a code to ${hint}. Enter it to confirm it is you.`, proveBodyApp: 'Enter the 6-digit code from your authenticator app.',
    codesTitle: 'Save these somewhere safe', codesBody: 'Each code works once if you lose your phone or cannot get your email. They are shown only now.',
    copyCodes: 'Copy the codes', codesSaved: 'I have saved them', copied: 'Copied.', securityOnNow: 'Extra security is on.', securityOffNow: 'Extra security is off.',
    emailNow: 'You will now get a code by email.',
    deleteTitle: 'Delete account',
    deleteBody: (email) => `This disables ${email} now and permanently erases it after 30 days. Sign in during those 30 days to restore everything.`,
    deleteConfirmPassword: 'Confirm your password', deleteRecentHint: 'Or, if you signed in within the last 10 minutes, leave this empty.',
    deleteSubmit: 'Delete my account', keepAccount: 'Keep my account', deleteReauth: 'Please sign in again to delete your account.', signInAgain: 'Sign in again',
    deletedDone: (date) => `Your account is disabled. It will be erased on ${date}. Sign in before then to restore it.`,
    signOut: 'Sign out',
  };
}
