export type AuthActionStatus = "idle" | "error" | "success";

export interface AuthActionState {
  status: AuthActionStatus;
  message?: string;
  fieldErrors?: Record<string, string>;
  unverifiedEmail?: string;
}

export interface AuthenticatedPatient {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  emailConfirmedAt: string | null;
  lastSignInAt: string | null;
  createdAt: string;
}

export interface AuthServiceResult<T = undefined> {
  ok: boolean;
  data?: T;
  errorMessage?: string;
  errorCode?:
    | "not_configured"
    | "invalid_credentials"
    | "email_not_confirmed"
    | "duplicate_email"
    | "rate_limited"
    | "session_missing"
    | "network_error"
    | "provider_error";
}
