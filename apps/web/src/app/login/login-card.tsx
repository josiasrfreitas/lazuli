"use client";
import copyPt from "../../i18n/pt";
import { MailCheck, Check } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";

import { Button, toastManager } from "@lazuli/ui";

import { submitLogin } from "./login-actions";
import { LoginForm, type LoginMode } from "./login-form";
import styles from "./login-entrance.module.css";

export type LoginInitialError = "denied" | "verification";
const DENIED_MESSAGE = copyPt.accessDeniedContactTheSchoolOffice;
const SET_PASSWORD_MODE = "set-password";
const DESCRIPTION: Record<LoginMode, string> = {
  password: copyPt.signInWithYourEmailAndPassword,
  "magic-link": copyPt.getEmailLinkSignWithoutPassword,
  register: copyPt.weLlSendLinkEmailAddressHereChoosePassword,
  recover: copyPt.wellEmailYouLinkChooseNewPassword,
  reset: copyPt.chooseAPasswordToSignInToLazuli,
  "set-password": copyPt.chooseAPasswordForFutureSignInsToLazuli,
};

function initialLoginError(error: LoginInitialError | null): string | null {
  if (error === "denied") return DENIED_MESSAGE;
  if (error === "verification") return copyPt.linkInvalidOrHasExpiredRequestNewOneBelow;
  return null;
}

function useLoginToken(token: string | null): {
  linkToken: string | null;
  linkReady: boolean;
  setLinkToken: Dispatch<SetStateAction<string | null>>;
} {
  const [linkToken, setLinkToken] = useState(token);
  const [linkReady, setLinkReady] = useState(false);
  useEffect(() => {
    const fragmentToken = new URLSearchParams(globalThis.location.hash.slice(1)).get("token");
    setLinkToken(fragmentToken || token);
    setLinkReady(true);
    if (fragmentToken || (token && globalThis.location.search.includes("token="))) {
      globalThis.history.replaceState(globalThis.history.state, "", globalThis.location.pathname);
    }
  }, [token]);
  return { linkToken, linkReady, setLinkToken };
}

function useLoginFocus({
  container,
  mode,
  complete,
  invalidReset,
}: {
  container: RefObject<HTMLDivElement | null>;
  mode: LoginMode;
  complete: boolean;
  invalidReset: boolean;
}): void {
  const lastFocusState = useRef({ mode, complete, invalidReset });
  useEffect(() => {
    if (
      lastFocusState.current.mode === mode &&
      lastFocusState.current.complete === complete &&
      lastFocusState.current.invalidReset === invalidReset
    )
      return;
    lastFocusState.current = { mode, complete, invalidReset };
    container.current
      ?.querySelector<HTMLElement>(complete ? '[role="status"]' : "input, button")
      ?.focus({ preventScroll: true });
  }, [container, mode, complete, invalidReset]);
}

type LoginCardInput = {
  initialError: LoginInitialError | null;
  initialMode?: LoginMode;
  token?: string | null;
  returnTo?: string | null;
};

type LoginSubmitContext = {
  mode: LoginMode;
  email: string;
  token: string | null;
  returnTo: string | null;
  submitting: RefObject<boolean>;
  setPending: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setExpired: Dispatch<SetStateAction<boolean>>;
  setComplete: Dispatch<SetStateAction<boolean>>;
};

function finishLoginSubmit(
  context: LoginSubmitContext,
  failure: Awaited<ReturnType<typeof submitLogin>>,
): void {
  if (failure) {
    if (failure.invalidCredentials) toastManager.add({ title: failure.message, type: "error" });
    else context.setError(failure.expired ? null : failure.message);
    context.setExpired(Boolean(failure.expired));
  } else {
    context.setError(null);
    context.setExpired(false);
    if (context.mode === "password") return;
    context.setComplete(true);
  }
  context.setPending(false);
  context.submitting.current = false;
}

function createLoginSubmit(
  context: LoginSubmitContext,
): (event: FormEvent<HTMLFormElement>) => Promise<void> {
  return async (event) => {
    event.preventDefault();
    if (context.submitting.current || !event.currentTarget.reportValidity()) return;
    const passwordValue = new FormData(event.currentTarget).get("password");
    const password = typeof passwordValue === "string" ? passwordValue : "";
    context.submitting.current = true;
    context.setPending(true);
    context.setError(null);
    const failure = await submitLogin({
      mode: context.mode,
      email: context.email.trim(),
      password,
      token: context.token,
      returnTo: context.returnTo,
    });
    finishLoginSubmit(context, failure);
  };
}

function useLoginCard({
  initialError,
  initialMode = "password",
  token = null,
  returnTo = null,
}: LoginCardInput): LoginCardViewProps {
  const [mode, setMode] = useState<LoginMode>(
    initialError === "verification" ? "magic-link" : initialMode,
  );
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [modeDirection, setModeDirection] = useState<"forward" | "back" | null>(null);
  const [error, setError] = useState(initialLoginError(initialError));
  const container = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const [expired, setExpired] = useState(false);
  const { linkToken, linkReady, setLinkToken } = useLoginToken(token);
  const definingPassword = mode === "reset" || mode === SET_PASSWORD_MODE;
  const invalidReset = definingPassword && linkReady && (!linkToken || expired);
  const requestMode = mode === SET_PASSWORD_MODE ? "register" : "recover";
  useLoginFocus({ container, mode, complete, invalidReset });
  const changeMode = (next: LoginMode): void => {
    setModeDirection(next === "password" ? "back" : "forward");
    setMode(next);
    setComplete(false);
    setError(null);
    setExpired(false);
    setLinkToken(null);
    if (linkToken || globalThis.location.pathname !== "/login")
      globalThis.history.replaceState(globalThis.history.state, "", "/login");
  };
  const handleSubmit = createLoginSubmit({
    mode,
    email,
    token: linkToken,
    returnTo,
    submitting,
    setPending,
    setError,
    setExpired,
    setComplete,
  });
  const status = { mode, email, pending, complete, modeDirection, error, container };
  const actions = { setEmail, changeMode, handleSubmit };
  return { ...status, invalidReset, definingPassword, requestMode, ...actions };
}

export function LoginCard(props: LoginCardInput): ReactNode {
  const view = useLoginCard(props);
  return <LoginCardView {...view} />;
}

type LoginCardViewProps = {
  mode: LoginMode;
  email: string;
  pending: boolean;
  complete: boolean;
  modeDirection: "forward" | "back" | null;
  error: string | null;
  container: RefObject<HTMLDivElement | null>;
  invalidReset: boolean;
  definingPassword: boolean;
  requestMode: LoginMode;
  setEmail: Dispatch<SetStateAction<string>>;
  changeMode: (next: LoginMode) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
};

function LoginCardView({
  mode,
  email,
  pending,
  complete,
  modeDirection,
  error,
  container,
  invalidReset,
  definingPassword,
  requestMode,
  setEmail,
  changeMode,
  handleSubmit,
}: LoginCardViewProps): ReactNode {
  return (
    <div
      ref={container}
      className={styles.accessContent}
      data-login-reveal="form"
      data-mode-change={modeDirection ?? undefined}
    >
      <LoginCardHeading
        mode={mode}
        complete={complete}
        definingPassword={definingPassword}
        invalidReset={invalidReset}
      />
      {complete ? (
        <LoginComplete mode={mode} email={email} onBack={() => changeMode("password")} />
      ) : (
        <LoginCardMethods
          {...{
            mode,
            email,
            pending,
            error,
            invalidReset,
            definingPassword,
            requestMode,
            setEmail,
            changeMode,
            handleSubmit,
          }}
        />
      )}
    </div>
  );
}

function LoginCardHeading({
  mode,
  complete,
  invalidReset,
  definingPassword,
}: {
  mode: LoginMode;
  complete: boolean;
  invalidReset: boolean;
  definingPassword: boolean;
}): ReactNode {
  let heading = invalidReset ? copyPt.requestANewLink : title(mode);
  if (complete) heading = definingPassword ? copyPt.passwordSaved : copyPt.checkYourEmail;
  return (
    <h2
      key={`title-${complete ? "complete" : mode}`}
      className={styles.accessTitle}
      id="login-title"
    >
      {heading}
    </h2>
  );
}

type LoginMethodsProps = Pick<
  LoginCardViewProps,
  | "mode"
  | "email"
  | "pending"
  | "error"
  | "invalidReset"
  | "definingPassword"
  | "requestMode"
  | "setEmail"
  | "changeMode"
  | "handleSubmit"
>;

function LoginCardMethods({
  mode,
  email,
  pending,
  error,
  invalidReset,
  definingPassword,
  requestMode,
  setEmail,
  changeMode,
  handleSubmit,
}: LoginMethodsProps): ReactNode {
  return (
    <>
      <p
        key={`description-${mode}`}
        className={
          invalidReset ? "mt-3 text-body text-marquee-foreground" : styles.accessDescription
        }
        role={invalidReset ? "alert" : undefined}
      >
        {invalidReset ? copyPt.thisLinkIsInvalidOrExpired : DESCRIPTION[mode]}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-body text-marquee-foreground">
          {error}
        </p>
      )}
      <div key={`methods-${mode}`} className={styles.methods}>
        <div className={styles.controlStack}>
          {invalidReset ? (
            <Button onClick={() => changeMode(requestMode)}>{copyPt.requestNewLink}</Button>
          ) : (
            <LoginForm
              key={mode}
              mode={mode}
              pending={pending}
              email={email}
              setEmail={setEmail}
              onSubmit={(event) => void handleSubmit(event)}
              onModeChange={changeMode}
              className={styles.emailForm}
            />
          )}
          {!invalidReset && definingPassword && error && (
            <Button variant="secondary" onClick={() => changeMode(requestMode)}>
              {copyPt.requestNewLink}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function title(mode: LoginMode): ReactNode {
  if (mode === "register" || mode === "set-password") return copyPt.setYourPasswordSentence;
  if (mode === "recover") return copyPt.getYourAccessBack;
  if (mode === "reset") return copyPt.yourNewPassword;
  if (mode === "magic-link") return copyPt.getInThroughTheEmail;
  return (
    <>
      {copyPt.welcome} <span>{copyPt.back3}</span>
    </>
  );
}

function LoginComplete({
  mode,
  email,
  onBack,
}: {
  mode: LoginMode;
  email: string;
  onBack: () => void;
}): ReactNode {
  const saved = mode === "reset" || mode === SET_PASSWORD_MODE;
  const passwordEmail = mode === "recover" || mode === "register";
  return (
    <div className={styles.sent} role="status" tabIndex={-1}>
      <div className={styles.sentMark} aria-hidden="true">
        {saved ? <Check /> : <MailCheck />}
      </div>
      <p className="text-body leading-relaxed">
        <CompleteMessage mode={mode} email={email} />
      </p>
      {!saved && (
        <p className="mt-4 text-body leading-relaxed text-marquee-muted">
          {copyPt.ifYouCanTFindEmailOutSpamBox}
          {passwordEmail &&
            " Abra o link para escolher sua senha no site. Ele vale por 15 minutos."}
        </p>
      )}
      <Button className="mt-5" size="lg" variant={saved ? "primary" : "secondary"} onClick={onBack}>
        {saved ? copyPt.signInWithMyPassword : copyPt.backToLogin}
      </Button>
    </div>
  );
}

function CompleteMessage({ mode, email }: { mode: LoginMode; email: string }): ReactNode {
  if (mode === "reset" || mode === SET_PASSWORD_MODE)
    return copyPt.allSetEnterYourEmailAndNewPassword;
  if (mode === "recover" || mode === "register")
    return (
      <>
        {copyPt.if} <strong>{email}</strong> {copyPt.haveAccessLazuliYouWillReceiveLink}{" "}
        {mode === "register" ? "cadastrar" : "recuperar"} {copyPt.yourPassword2}
      </>
    );
  return (
    <>
      {copyPt.if} <strong>{email}</strong> {copyPt.youHaveAccessLazuliYouWillReceiveLinkEnter}
    </>
  );
}
