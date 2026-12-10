export function getBackendUrl(): string {
  const url = (process.env.NEXT_PUBLIC_BACKEND_URL || "")
    .trim()
    .replace(/\/+$/, "");

  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_BACKEND_URL is not configured. Please set it in your environment variables."
    );
  }

  return url;
}
