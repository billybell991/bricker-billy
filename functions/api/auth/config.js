import { json } from "../../_lib/env.js";

/** Public bootstrap info for the sign-in screen: the Google client ID is not a secret. */
export const onRequestGet = ({ env }) => json({ clientId: env.GOOGLE_CLIENT_ID ?? null });
