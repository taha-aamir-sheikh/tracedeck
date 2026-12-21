interface SecretType {
  readonly name: string;
  readonly advice: string;
}

/** Formats that tell nothing sure about their maker get no guess. */
const UNSURE =
  "Check where this came from. If it is real, replace it where it is used.";

const TYPES: Readonly<Record<string, SecretType>> = {
  "aws-key": {
    name: "AWS key",
    advice:
      "Long-term key (AKIA…): rotate it in AWS IAM → Users → Security credentials.",
  },
  "google-key": {
    name: "Google key",
    advice:
      "Restrict or delete it in Google Cloud → APIs & Services → Credentials.",
  },
  "stripe-key": {
    name: "Stripe key",
    advice: "Roll it in the Stripe Dashboard → Developers → API keys.",
  },
  "anthropic-key": {
    name: "Anthropic key",
    advice: "Rotate it at console.anthropic.com → API keys.",
  },
  "openai-key": {
    name: "OpenAI key",
    advice: "Revoke it at platform.openai.com → API keys.",
  },
  "github-token": {
    name: "GitHub token",
    advice:
      "Revoke it in GitHub → Settings → Developer settings → Personal access tokens.",
  },
  "npm-token": {
    name: "npm token",
    advice: "Revoke it on npmjs.com → Access Tokens, or with npm token revoke.",
  },
  "slack-token": {
    name: "Slack token",
    advice: "Revoke it at api.slack.com/apps → your app → OAuth & Permissions.",
  },
  "service-token": { name: "Token of another service", advice: UNSURE },
  "private-key": {
    name: "Private key",
    advice:
      "Make a new key pair and remove the old one wherever it is trusted.",
  },
  "connection-password": {
    name: "Password in a connection string",
    advice: "Change this password in the database or service it opens.",
  },
  "url-password": {
    name: "Password in a link",
    advice: "Change this password in the service the link opens.",
  },
  "auth-header": {
    name: "Authorization header",
    advice: "Revoke this token in the service it was sent to.",
  },
  jwt: {
    name: "Sign-in token (JWT)",
    advice: "Sign out of the service that issued it, or revoke it there.",
  },
  secret: {
    name: "Password or token",
    advice: `Found by its name, such as DB_PASSWORD, so it may be harmless. ${UNSURE}`,
  },
};

const TEMPORARY_AWS =
  "Temporary key (ASIA…): it usually expires within hours, so an old one is very likely dead.";

/** The preview's first 4 characters tell AWS's temporary keys from long-term ones. */
export const secretType = (type: string, preview = ""): SecretType => {
  const known = TYPES[type] ?? {
    name: type.replaceAll("-", " "),
    advice: UNSURE,
  };
  return type === "aws-key" && preview.startsWith("ASIA")
    ? { ...known, advice: TEMPORARY_AWS }
    : known;
};
