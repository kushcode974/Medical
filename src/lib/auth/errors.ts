/**
 * Maps provider authentication errors to safe, calm, non-enumerating messages.
 */
export function mapAuthErrorMessage(
  rawMessage: string | undefined,
  context: "login" | "register" | "verify" | "forgot" | "reset"
): string {
  const message = (rawMessage ?? "").toLowerCase();

  if (message.includes("rate limit") || message.includes("too many requests")) {
    if (context === "register" || context === "verify") {
      return "Email sending limit reached on the auth provider. Please wait a bit before creating another account or resending verification.";
    }
    return "Too many attempts right now. Please wait a moment before trying again.";
  }

  if (context === "login") {
    if (message.includes("email not confirmed")) {
      return "Your email address has not been verified yet. Please check your inbox or request a new verification link.";
    }
    if (
      message.includes("invalid login credentials") ||
      message.includes("invalid_credentials")
    ) {
      return "The email or password you entered does not match our records.";
    }
    return "Unable to sign in right now. Please check your details and try again.";
  }

  if (context === "register") {
    if (
      message.includes("already registered") ||
      message.includes("already exists")
    ) {
      return "An account with this email address already exists. Try signing in or resetting your password.";
    }
    if (message.includes("password")) {
      return "Please choose a stronger password that meets all security requirements.";
    }
    if (message.includes("email") && message.includes("invalid")) {
      return "Please enter a valid, deliverable email address.";
    }
    return "Unable to create your account right now. Please review your details and try again.";
  }

  if (context === "verify") {
    return "We could not resend the verification email right now. Please wait a minute and try again.";
  }

  if (context === "forgot") {
    return "We could not process your reset request right now. Please try again shortly.";
  }

  if (context === "reset") {
    if (message.includes("same password") || message.includes("different")) {
      return "Your new password must be different from your previous password.";
    }
    if (message.includes("session") || message.includes("expired")) {
      return "Your password reset link has expired. Please request a new reset email.";
    }
    return "Unable to update your password right now. Please request a fresh reset link if the issue persists.";
  }

  return "An unexpected authentication error occurred. Please try again.";
}
