import { useSyncedList } from "./useSyncedList.js";
import {
  USED_PARTS_LOCAL_KEY,
  USED_PARTS_DIRTY_KEY,
  fetchUsedPartsFile,
  sanitizeUsedSets,
} from "./usedParts.js";

const fetchRemote = async (token) => {
  const file = await fetchUsedPartsFile(token);
  return file?.unauthorized ? file : file ? { list: file.sets } : null;
};

// Used-set parts state, synced to public/used_parts.json (see useSyncedList).
export function useUsedParts({ token, persist, onUnauthorized }) {
  const { list, update, status } = useSyncedList({
    localKey: USED_PARTS_LOCAL_KEY,
    dirtyKey: USED_PARTS_DIRTY_KEY,
    publicFile: "used_parts.json",
    sanitize: sanitizeUsedSets,
    fetchRemote,
    persist,
    token,
    onUnauthorized,
  });
  return { sets: list, update, status };
}
