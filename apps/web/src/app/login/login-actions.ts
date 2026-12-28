import copyPt from "../../i18n/pt";
import { authClient } from "~/lib/auth-client";
import { afterSignIn, emailedSignIn } from "~/lib/sign-in-return";

import type { LoginMode } from "./login-form";

const DENIED_MESSAGE = copyPt.accessDeniedContactTheSchoolOffice;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_UNAUTHORIZED = 401;
const LINK_SEND_ERROR = copyPt.couldNotSendLinkTryAgainFewMoments;

type LoginFailure = { message: string; expired?: boolean; invalidCredentials?: true };
type LoginInput = {
  mode: LoginMode;
  email: string;
  password: string;
  token: string | null;
  returnTo: string | null;
};

function passwordError(error: {
  status?: number | undefined;
  code?: string | undefined;
}): LoginFailure {
  if (error.status === HTTP_TOO_MANY_REQUESTS)
    return { message: copyPt.aLotAttemptsWaitWhileTryAgain };
  if (error.code === "STAFF_ACCESS_DENIED") return { message: DENIED_MESSAGE };
  if (error.status === HTTP_UNAUTHORIZED || error.code === "INVALID_EMAIL_OR_PASSWORD")
    return {
      invalidCredentials: true,
      message: copyPt.incorrectEmailOrPasswordCheckDataTryAgain,
    };
  return { message: copyPt.couldNotGetNowTryAgainFewMoments };
}

async function signInWithPassword({
  email,
  password,
  returnTo,
}: LoginInput): Promise<LoginFailure | null> {
  const result = await authClient.signIn.email({ email, password });
  if (result.error) return passwordError(result.error);
  globalThis.location.assign(afterSignIn(returnTo));
  return null;
}

async function sendMagicLink({ email, returnTo }: LoginInput): Promise<LoginFailure | null> {
  const result = await authClient.signIn.magicLink({
    email,
    ...emailedSignIn(returnTo, globalThis.location.origin),
  });
  return result.error ? { message: LINK_SEND_ERROR } : null;
}

async function requestPasswordLink(mode: LoginMode, email: string): Promise<LoginFailure | null> {
  const result = await authClient.requestPasswordReset({
    email,
    redirectTo: mode === "register" ? "/cadastrar-senha" : "/login?mode=reset",
  });
  return result.error ? { message: LINK_SEND_ERROR } : null;
}

function resetPasswordError(code: string | undefined): LoginFailure {
  if (code === "INVALID_TOKEN")
    return {
      expired: true,
      message: copyPt.invalidOrExpiredLinkRequestNewLinkSetPassword,
    };
  if (code === "PASSWORD_TOO_SHORT") return { message: copyPt.minimumOf8Characters };
  return { message: copyPt.couldNotSavePasswordTryAgain };
}

async function savePassword(password: string, token: string | null): Promise<LoginFailure | null> {
  const result = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
  if (result.error) return resetPasswordError(result.error.code);
  globalThis.history.replaceState(globalThis.history.state, "", "/login");
  return null;
}

/** Errors never reveal whether the supplied credentials belong to a staff member. */
export async function submitLogin(input: LoginInput): Promise<LoginFailure | null> {
  const { mode, email, password, token } = input;
  try {
    if (mode === "password") return await signInWithPassword(input);
    if (mode === "magic-link") return await sendMagicLink(input);
    if (mode === "recover" || mode === "register") return await requestPasswordLink(mode, email);
    return await savePassword(password, token);
  } catch {
    return { message: copyPt.couldNotConnectCheckYourConnectionAndTryAgain };
  }
}
