import { githubToken, saveGithubToken } from "../../_lib/github.js";
import { json } from "../../_lib/env.js";

// GET → { configured } : whether the server holds a GitHub token (the token itself never leaves the server).
// POST { token } → saves it after checking it can write to the repo. Admins only.
export const onRequestGet = async ({ env }) => json({ configured: !!(await githubToken(env)) });
export const onRequestPost = saveGithubToken;
