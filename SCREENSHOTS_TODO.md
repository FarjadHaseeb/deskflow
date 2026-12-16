# Postman screenshots – done

All six screenshots were taken in the Postman desktop app against the running stack (collection
`postman/DeskFlow.postman_collection.json`, environment `DeskFlow local`) and saved in `report/screenshots/`:

| File | Request |
|---|---|
| postman_register.png | 1. Auth and tenants / Register company (tenant + first admin) – 201 |
| postman_login.png | 1. Auth and tenants / Login Acme admin – 200 |
| postman_rbac_403.png | 2. Users (RBAC) / List users as customer -> 403 |
| postman_validation_400.png | 3. Tickets and comments / Create ticket invalid -> 400 |
| postman_xcache_miss.png | 3. Tickets and comments / List tickets (1st) – X-Cache: MISS |
| postman_xcache_hit.png | 3. Tickets and comments / List tickets (2nd) – X-Cache: HIT |

Repository: https://github.com/FarjadHaseeb/deskflow (in `report/repo_url.txt`).

## Rebuild the report

```
python report/build/build_report.py
docker build -t local/lo-convert:1 report/build    # once
docker run --rm -v "${PWD}/report:/data" -v "C:/Windows/Fonts:/usr/share/fonts/win:ro" local/lo-convert:1 soffice --headless --convert-to pdf --outdir /data /data/DeskFlow_Report.docx
```
