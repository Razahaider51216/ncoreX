# Ncore Key System (Cloudflare Pages + GitHub Storage)

## Structure
- `public/index.html` — Admin Key Generator & HWID Management Dashboard
- `functions/api/verify.js` — `POST /api/verify` (called by `Ncore-corrected/Real.exe`)
- `functions/api/admin.js` — `GET / POST / PATCH / DELETE /api/admin`
- `functions/api/_github.js` — GitHub Contents API read/write helper
- `keys.json` — License & HWID store

## Cloudflare Pages Setup
1. Push this folder to GitHub (e.g. `Razahaider51216/ncore-key-system`).
2. In **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**, select the repo:
   - **Build command**: *(leave blank)*
   - **Build output directory**: `public`
3. Under **Settings → Environment Variables (Production)**, add two **Encrypted Secrets**:
   - `GITHUB_TOKEN` = your GitHub PAT (with `Contents: Read and write` permission on the repo)
   - `ADMIN_PASSWORD` = your chosen admin dashboard password
4. Deploy. Your verify endpoint will be `https://<your-project>.pages.dev/api/verify`.
5. Update the baked-in API URL in `Ncore-corrected/Real.exe` by running:
   ```powershell
   python ncore_branding\patch_key_gate.py --api-url "https://<your-project>.pages.dev/api/verify"
   ```
