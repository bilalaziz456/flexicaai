/**
 * What a profile picture upload may be — one rule for the person uploading their
 * own (Settings / Account) and a clinic admin uploading a doctor's (the staff
 * record). Pure, so both actions share it.
 *
 * The type is checked against an allow-list and the stored extension comes from it,
 * never from the file name: a picture is served back with the type its extension
 * names, so trusting the browser here would let an upload choose its own
 * Content-Type (conventions §14).
 */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

const AVATAR_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** The extension to store the picture under, or a message for the person. */
export function checkAvatarFile(file: unknown): { ext: string } | { error: string } {
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image to upload." };
  const ext = AVATAR_EXT[file.type];
  if (!ext) return { error: "Use a JPG, PNG or WebP image." };
  if (file.size > MAX_AVATAR_BYTES) return { error: "Image must be under 2 MB." };
  return { ext };
}
