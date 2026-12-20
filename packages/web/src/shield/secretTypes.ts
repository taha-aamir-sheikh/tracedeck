interface SecretType {
  readonly name: string;
  readonly advice: string;
}

const key = (name: string, provider: string): SecretType => ({
  name,
  advice: `Rotate this key in your ${provider} account; it may be in old logs and backups.`,
});

const TYPES: Readonly<Record<string, SecretType>> = {
  "aws-key": key("AWS key", "AWS"),
  "google-key": key("Google key", "Google Cloud"),
  "stripe-key": key("Stripe key", "Stripe"),
  "anthropic-key": key("Anthropic key", "Anthropic"),
  "openai-key": key("OpenAI key", "OpenAI"),
  "github-token": key("GitHub token", "GitHub"),
  "npm-token": key("npm token", "npm"),
  "slack-token": key("Slack token", "Slack"),
  "service-token": {
    name: "Token of another service",
    advice:
      "Rotate this token in the service that made it; it may be in old logs and backups.",
  },
  "private-key": {
    name: "Private key",
    advice:
      "Make a new key pair and remove the old one wherever it is trusted; it may be in old logs and backups.",
  },
  "connection-password": {
    name: "Password in a connection string",
    advice:
      "Change this password in the database or service it opens; it may be in old logs and backups.",
  },
  "url-password": {
    name: "Password in a link",
    advice:
      "Change this password in the service the link opens; it may be in old logs and backups.",
  },
  "auth-header": {
    name: "Authorization header",
    advice:
      "Revoke this token in the service it was sent to; it may be in old logs and backups.",
  },
  jwt: {
    name: "Sign-in token (JWT)",
    advice:
      "Sign out of the service that issued it, or revoke it there; it may be in old logs and backups.",
  },
  secret: {
    name: "Other passwords and tokens",
    advice:
      "Replace this value where it is used; it may be in old logs and backups. These are found by their name, such as DB_PASSWORD, so some may be harmless.",
  },
};

export const secretType = (type: string): SecretType =>
  TYPES[type] ?? { name: type.replaceAll("-", " "), advice: "" };
