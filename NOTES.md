# Notes

## Sharing the dashboard with other BrickLink sellers (2026-12-29, undecided, revisit later)

Idea: release the dashboard free and public first to build trust and get feedback, and maybe add a paid extra later.

- Likely licence: AGPL-3.0 (free, no registration; add a `LICENSE` file). MIT if maximum adoption matters more than blocking paid hosted clones.
- A public repo can't be taken back, so prep first:
  1. Audit git history for secrets and rotate any key that was ever committed.
  2. Move personal settings (`ALLOWED_EMAILS` in `wrangler.toml`, project names, bin-tag rules, label printer settings) into config or env.
  3. Write a README with setup steps (Cloudflare Pages, keys).
  4. Check dependency licences are AGPL-compatible.
  5. Check BrickLink API terms before charging anyone.
- Only accept your own code, or get contributor sign-off, so you can relicense later.
- Skip a hidden Pro repo until people actually use it. A tip jar or GitHub Sponsors link is enough for now.
- Possible first step: secrets audit plus a list of hard-coded personal settings.
