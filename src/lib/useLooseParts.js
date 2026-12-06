import { useSyncedList } from "./useSyncedList.js";
import { LOOSE_LOCAL_KEY, LOOSE_DIRTY_KEY, fetchLoosePartsFile, sanitizeLooseParts } from "./looseParts.js";

// Loose parts stock, synced to public/loose_parts.json (see useSyncedList).
export function useLooseParts({ token, persist, onUnauthorized }) {
  const { list, update, status } = useSyncedList({
    localKey: LOOSE_LOCAL_KEY,
    dirtyKey: LOOSE_DIRTY_KEY,
    publicFile: "loose_parts.json",
    sanitize: sanitizeLooseParts,
    fetchRemote: async (token) => {
      const file = await fetchLoosePartsFile(token);
      return file?.unauthorized ? file : file ? { list: file.list ?? [] } : null;
    },
    persist,
    token,
    onUnauthorized,
  });
  return { stock: list, update, status };
}
