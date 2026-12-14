export function isMacPlatform(
  platform: string,
  userAgent: string,
): boolean {
  return /Mac|iPhone|iPad|iPod/.test(`${platform} ${userAgent}`);
}

export function selectionKeyForPlatform(
  isMac: boolean,
): "Meta" | "Control" {
  return isMac ? "Meta" : "Control";
}

export function selectionModifierLabel(isMac: boolean): "⌘" | "Ctrl" {
  return isMac ? "⌘" : "Ctrl";
}
