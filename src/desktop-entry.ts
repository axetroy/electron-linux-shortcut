export const OWNER_MARKER = "X-Electron-Shortcut=1";

/** Strip line breaks so no generated field can span multiple lines. */
function stripLineBreaks(value: unknown): string {
  return String(value == null ? "" : value).replace(/[\r\n]+/g, "");
}

/** Keep the name non-empty and safe to use as a file name. */
export function sanitizeName(value: unknown): string {
  const cleaned = stripLineBreaks(value).trim();
  if (!cleaned) {
    throw new Error("name must be a non-empty string without newlines");
  }
  return cleaned.replace(/\//g, "-");
}

/**
 * Format one Exec field according to the freedesktop Desktop Entry spec.
 * Values containing whitespace or special characters are double quoted, and
 * `"`, `` ` ``, `$` and `\` are backslash escaped.
 */
export function formatExecArg(value: unknown): string {
  const text = stripLineBreaks(value);
  if (text === "") {
    return '""';
  }

  const needsQuotes = /[\s"'`\\$;&|<>*?()#~]/.test(text);
  const escaped = text.replace(/([\\"$`])/g, "\\$1");
  return needsQuotes ? `"${escaped}"` : escaped;
}

/** Build the full Exec value from a command and its arguments. */
export function buildExec(command: unknown, args: unknown): string {
  const commandText = stripLineBreaks(command);
  if (!commandText) {
    throw new Error("command must be a non-empty string");
  }

  const list = Array.isArray(args) ? args : [];
  return [commandText, ...list].map(formatExecArg).join(" ");
}

export interface DesktopEntryFields {
  name: string;
  exec: string;
  icon: string | null;
  startupWMClass: string | null;
}

/** Build the text of a `.desktop` file. */
export function buildDesktopEntry({
  name,
  exec,
  icon,
  startupWMClass,
}: DesktopEntryFields): string {
  const lines = [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${sanitizeName(name)}`,
    `Exec=${stripLineBreaks(exec)}`,
  ];

  if (icon) {
    lines.push(`Icon=${stripLineBreaks(icon)}`);
  }

  lines.push("Terminal=false");

  if (startupWMClass) {
    lines.push(`StartupWMClass=${stripLineBreaks(startupWMClass)}`);
  }

  lines.push(OWNER_MARKER, "");
  return lines.join("\n");
}
