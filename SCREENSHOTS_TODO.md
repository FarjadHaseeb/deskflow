# Screenshots you still have to take (Postman)

The report has red dashed boxes where these go. Save each PNG in `report/screenshots/` with the exact
file name, then rebuild the report (last section).

## Before you start

1. Start the system and seed it (README). Run the seed again if you already ran the demo or Newman,
   so the data is fresh: `docker compose exec api npm run seed`
2. In Postman: **Import** → `postman/DeskFlow.postman_collection.json` and `postman/DeskFlow.postman_environment.json`.
3. Select the environment **DeskFlow local** (top right).
4. Send the requests **in folder order** (the later ones use tokens saved by the login requests).
5. For each screenshot show: the request (method + URL + body), the status code, and the response body
   (for the X-Cache ones, the **Headers** tab of the response).

## The six screenshots

| # | File name | Folder / request to send | What you should see |
|---|---|---|---|
| 1 | `postman_register.png` | 1. Auth and tenants → **Register company (tenant + first admin)** | `201 Created`; body with `tenant`, `user` (role `admin`, no password), `accessToken`, `refreshToken` |
| 2 | `postman_login.png` | 1. Auth and tenants → **Login Acme admin** | `200 OK`; body with `user`, `tenant`, `accessToken`, `refreshToken`, `expiresIn: "15m"` |
| 3 | `postman_rbac_403.png` | 2. Users (RBAC) → **List users as customer -> 403** (first send "Login Acme customer") | `403 Forbidden`; `{"error":{"code":"FORBIDDEN", ...}}` |
| 4 | `postman_validation_400.png` | 3. Tickets and comments → **Create ticket invalid -> 400** | `400 Bad Request`; `code: "VALIDATION_ERROR"` and a `details` list (title, description, priority) |
| 5 | `postman_xcache_miss.png` | 3. Tickets and comments → **List tickets (1st) -> X-Cache MISS** (send "Create ticket (customer)" just before) | Headers tab: `X-Cache: MISS` |
| 6 | `postman_xcache_hit.png` | 3. Tickets and comments → **List tickets (2nd) -> X-Cache HIT** (within 60 s of #5) | Headers tab: `X-Cache: HIT` |

Tip: in Windows use **Win + Shift + S**, select the Postman window, then paste into Paint and save as PNG.
Note: login is limited to 5 attempts per minute per e-mail, so do not click a login request more than 5 times in a minute.

## Repository link

After you create the GitHub repository and push (commands are in the final message from Claude), put the
URL in a file `report/repo_url.txt` (one line, e.g. `https://github.com/<you>/deskflow`). The cover page
and section 12 will show it after the rebuild.

## Rebuild the report

From the project folder:

```
python report/build/build_report.py
docker build -t local/lo-convert:1 report/build    # once
docker run --rm -v "${PWD}/report:/data" -v "C:/Windows/Fonts:/usr/share/fonts/win:ro" local/lo-convert:1 soffice --headless --convert-to pdf --outdir /data /data/DeskFlow_Report.docx
```

(The second command needs the `local/lo-convert:1` image; you can also just open the .docx in Word and use
File → Save As → PDF.) Or simply tell Claude "screenshots added, rebuild the report".
