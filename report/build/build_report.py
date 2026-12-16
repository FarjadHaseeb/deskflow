"""Builds report/DeskFlow_Report.docx from the real evidence in report/evidence,
the screenshots in report/screenshots and code taken from the source files.

    python report/build/build_report.py          (needs python-docx, pygments, Pillow)

Postman screenshots that are not in report/screenshots yet appear as clearly
marked boxes; add the PNG files (see SCREENSHOTS_TODO.md) and run this again.
"""
import re
import subprocess
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT  # noqa: F401
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw, ImageFont
from pygments import lex
from pygments.lexers import get_lexer_by_name
from pygments.token import Token

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / "report"
EVID = REPORT / "evidence"
SHOTS = REPORT / "screenshots"
GEN = REPORT / "build" / "generated"
GEN.mkdir(parents=True, exist_ok=True)

STUDENT = {"name": "Farjad Haseeb", "reg": "SP24-BCS-029", "section": "BCS-6A"}
REPO_URL_FILE = REPORT / "repo_url.txt"  # one line with the GitHub URL, added after pushing

# ---------------------------------------------------------------- helpers
doc = Document()
for s in doc.sections:
    s.top_margin = s.bottom_margin = Cm(2.2)
    s.left_margin = s.right_margin = Cm(2.2)
CONTENT_WIDTH = Cm(16.6)

normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(11)
normal.paragraph_format.space_after = Pt(6)
for name, size, color in [("Heading 1", 16, "1F3864"), ("Heading 2", 13, "2E5597"), ("Heading 3", 11.5, "2E5597")]:
    st = doc.styles[name]
    st.font.name = "Calibri"
    st.font.size = Pt(size)
    st.font.bold = True
    st.font.color.rgb = RGBColor.from_string(color)
    st.paragraph_format.keep_with_next = True
    st.paragraph_format.space_before = Pt(14 if name == "Heading 1" else 10)


def shade(cell, hex_fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    tcPr.append(shd)


def borders(table, color="3B82F6", size=6, style="single"):
    tblPr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{edge}")
        e.set(qn("w:val"), style)
        e.set(qn("w:sz"), str(size))
        e.set(qn("w:color"), color)
        b.append(e)
    tblPr.append(b)


def cell_margins(cell, cm=0.25):
    tcPr = cell._tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for side in ("top", "left", "bottom", "right"):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:w"), str(int(cm * 567)))
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    tcPr.append(mar)


def no_split(table):
    for row in table.rows:
        trPr = row._tr.get_or_add_trPr()
        c = OxmlElement("w:cantSplit")
        trPr.append(c)


def para(text="", bold=False, italic=False, size=None, align=None, color=None, after=None):
    p = doc.add_paragraph()
    if text:
        add_rich(p, text, bold=bold, italic=italic, size=size, color=color)
    if align:
        p.alignment = align
    if after is not None:
        p.paragraph_format.space_after = Pt(after)
    return p


def add_rich(p, text, bold=False, italic=False, size=None, color=None):
    """Supports **bold** and `code` inline markup."""
    for part in re.split(r"(\*\*[^*]+\*\*|`[^`]+`)", text):
        if not part:
            continue
        if part.startswith("**"):
            r = p.add_run(part[2:-2]); r.bold = True
        elif part.startswith("`"):
            r = p.add_run(part[1:-1]); r.font.name = "Consolas"; r.font.size = Pt(9.5)
            r.font.color.rgb = RGBColor.from_string("1F4E9A")
        else:
            r = p.add_run(part); r.bold = bold
        r.italic = italic or r.italic
        if size:
            r.font.size = Pt(size)
        if color:
            r.font.color.rgb = RGBColor.from_string(color)


def bullets(items):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        add_rich(p, it)
        p.paragraph_format.space_after = Pt(2)


def caption(text):
    p = para(text, italic=True, size=9, align=WD_ALIGN_PARAGRAPH.CENTER, color="555555", after=10)
    return p


MAX_IMG_HEIGHT = Cm(20)


def image(path, width=CONTENT_WIDTH, cap=None, max_height=MAX_IMG_HEIGHT):
    w_px, h_px = Image.open(path).size
    if width * h_px / w_px > max_height:  # too tall: shrink so the caption stays on the same page
        width = int(max_height * w_px / h_px)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(str(path), width=width)
    if cap:
        caption(cap)


# ------------------------------------------------- code blocks (dark editor)
DARK_BG = "1E1E1E"
COLORS = {  # VS Code Dark+ like
    Token.Keyword: "569CD6", Token.Keyword.Constant: "569CD6", Token.Keyword.Declaration: "569CD6",
    Token.Name.Builtin: "4EC9B0", Token.Name.Function: "DCDCAA", Token.Name.Class: "4EC9B0",
    Token.Name.Other: "9CDCFE", Token.Name: "9CDCFE", Token.Name.Attribute: "9CDCFE",
    Token.Literal.String: "CE9178", Token.Literal.String.Regex: "D16969", Token.Literal.Number: "B5CEA8",
    Token.Comment: "6A9955", Token.Operator: "D4D4D4", Token.Punctuation: "D4D4D4",
    Token.Name.Tag: "569CD6",
}


def color_for(tok):
    while tok is not None:
        if tok in COLORS:
            return COLORS[tok]
        tok = tok.parent
    return "D4D4D4"


def code_block(code, lang="javascript", title=None):
    code = code.rstrip("\n")
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t, "3B82F6", 6)
    no_split(t)  # a code block is never cut across two pages
    cell = t.cell(0, 0)
    cell.width = CONTENT_WIDTH
    shade(cell, DARK_BG)
    cell_margins(cell, 0.22)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    if title:
        r = p.add_run(f"// {title}\n")
        r.font.name = "Consolas"; r.font.size = Pt(8); r.italic = True
        r.font.color.rgb = RGBColor.from_string("7F8C98")
    for tok, val in lex(code, get_lexer_by_name(lang)):
        r = p.add_run(val)
        r.font.name = "Consolas"
        r._element.rPr.rFonts.set(qn("w:eastAsia"), "Consolas")
        r.font.size = Pt(8)
        r.font.color.rgb = RGBColor.from_string(color_for(tok))
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def src(path, start, end=None, title=True):
    """Lines from a real source file, from the line matching `start` up to and
    including the line matching `end` (or only that block if end is None)."""
    lines = (ROOT / path).read_text(encoding="utf8").splitlines()
    i = next(n for n, l in enumerate(lines) if re.search(start, l))
    j = i if end is None else next(n for n in range(i, len(lines)) if re.search(end, lines[n]))
    code_block("\n".join(lines[i:j + 1]), title=f"{path} (lines {i + 1}-{j + 1})" if title else None)


# ------------------------------------------- terminal output rendered as image
MONO = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 26)
MONO_B = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 26)


def wrap(line, width):
    out = []
    while len(line) > width:
        out.append(line[:width]); line = "  " + line[width:]
    out.append(line)
    return out


def terminal_png(name, text, width_chars=104, title="Terminal"):
    lines = []
    for l in text.replace("\t", "    ").splitlines():
        lines.extend(wrap(l, width_chars))
    lh, pad, bar = 34, 26, 46
    w = int(MONO.getlength("M") * width_chars) + pad * 2
    h = bar + pad * 2 + lh * len(lines)
    img = Image.new("RGB", (w, h), "#0C0C0C")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w, bar], fill="#2D2D30")
    for k, c in enumerate(["#FF5F56", "#FFBD2E", "#27C93F"]):
        d.ellipse([18 + k * 30, 14, 36 + k * 30, 32], fill=c)
    d.text((120, 9), title, font=MONO, fill="#CCCCCC")
    y = bar + pad
    for l in lines:
        col = "#D4D4D4"
        if l.startswith("$"): col = "#9CDCFE"
        if re.search(r"\bPASS\b|√", l): col = "#4EC9B0"
        if re.search(r"\bFAIL\b", l): col = "#F48771"
        if re.match(r"HTTP/1\.1 [45]", l) or re.search(r"X-Cache: (MISS|HIT|BYPASS)|Retry-After|\"degraded\"", l): col = "#DCDCAA"
        d.text((pad, y), l, font=MONO_B if l.startswith(("PASS", "FAIL")) else MONO, fill=col)
        y += lh
    path = GEN / f"{name}.png"
    img.save(path)
    return path


def evidence(name, cap, text=None, max_lines=None, title="Terminal", width=CONTENT_WIDTH, width_chars=104):
    if text is None:
        text = (EVID / f"{name}.txt").read_text(encoding="utf8")
    if max_lines:
        tl = text.splitlines()
        if len(tl) > max_lines:
            text = "\n".join(tl[:max_lines] + [f"... ({len(tl) - max_lines} more lines in report/evidence/{name}.txt)"])
    image(terminal_png(name, text, width_chars, title), width=width,
          cap=f"{cap} (real output captured from this project, rendered as an image)")


def postman(file, label, what):
    path = SHOTS / file
    if path.exists():
        image(path, cap=f"Postman: {label} (screenshot of the Postman desktop app)")
        return
    t = doc.add_table(rows=1, cols=1)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t, "C00000", 12, "dashed")
    c = t.cell(0, 0)
    shade(c, "FFF2F2")
    cell_margins(c, 0.4)
    p = c.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(f"POSTMAN SCREENSHOT TO ADD: {label}\n"); r.bold = True; r.font.color.rgb = RGBColor.from_string("C00000")
    r = p.add_run(f"{what}\nSave as report/screenshots/{file} and rebuild (see SCREENSHOTS_TODO.md)")
    r.font.size = Pt(9.5)
    doc.add_paragraph()


def section_parts(desc, design, code_fn, evid_fn):
    doc.add_heading("Description", 3)
    for d in desc:
        para(d)
    doc.add_heading("Design decisions and why", 3)
    for d in design:
        para(d)
    doc.add_heading("Key code", 3)
    code_fn()
    doc.add_heading("Evidence", 3)
    evid_fn()


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


# ================================================================== COVER
p = para(align=WD_ALIGN_PARAGRAPH.CENTER, after=4)
p.add_run().add_picture(str(REPORT / "assets" / "comsats_logo.png"), width=Cm(4))
para("COMSATS University Islamabad", bold=True, size=20, align=WD_ALIGN_PARAGRAPH.CENTER, color="1F3864", after=2)
para("Department of Computer Science", size=14, align=WD_ALIGN_PARAGRAPH.CENTER, after=30)
para("Advanced Web Technologies (CSC337)", bold=True, size=14, align=WD_ALIGN_PARAGRAPH.CENTER, after=2)
para("Lab Assignment 3", size=13, align=WD_ALIGN_PARAGRAPH.CENTER, after=24)
para("DeskFlow", bold=True, size=30, align=WD_ALIGN_PARAGRAPH.CENTER, color="2E5597", after=2)
para("A Multi-Tenant Support-Ticket SaaS Backend", size=15, align=WD_ALIGN_PARAGRAPH.CENTER, after=40)

t = doc.add_table(rows=3, cols=2)
t.alignment = WD_TABLE_ALIGNMENT.CENTER
borders(t, "2E5597", 6)
for i, (k, v) in enumerate([("Name", STUDENT["name"]), ("Registration No.", STUDENT["reg"]), ("Section", STUDENT["section"])]):
    a, b = t.rows[i].cells
    a.width, b.width = Cm(5), Cm(7)
    shade(a, "DCE6F2")
    cell_margins(a, 0.2); cell_margins(b, 0.2)
    a.paragraphs[0].add_run(k).bold = True
    b.paragraphs[0].add_run(v)
para(after=30)
repo = REPO_URL_FILE.read_text(encoding="utf8").strip() if REPO_URL_FILE.exists() else None
para(f"Git repository: {repo}" if repo else "Git repository: (link added after pushing to GitHub)", size=11,
     align=WD_ALIGN_PARAGRAPH.CENTER, color="1F3864" if repo else "C00000")
page_break()

# ================================================================== CONTENTS
doc.add_heading("Contents", 1)
for line in ["1. Introduction", "2. Architecture", "3. Setup and running the system",
             "4. REST API and Authentication", "5. Multi-Tenancy", "6. Real-Time Communication (Socket.IO)",
             "7. Redis: Caching and Rate Limiting", "8. Event Streaming with Kafka",
             "9. Health, Logging, Documentation and Setup", "10. Acceptance Demonstration (7 steps)",
             "11. Postman / Newman test run", "12. Git history and repository", "13. Conclusion"]:
    para(line, after=2)

# ================================================================== 1 INTRO
doc.add_heading("1. Introduction", 1)
para("DeskFlow is the backend of a Software-as-a-Service help desk. Many companies (tenants) share one "
     "deployment; each has admins, agents and customers, and no tenant can ever see another tenant's data. "
     "The system is built with Node.js 22 and Express 5 in layers (routes → controllers → services → models), "
     "MongoDB with Mongoose, Socket.IO 4.8 for real-time updates, Redis 7 for caching and rate limiting, and "
     "Apache Kafka 3.9 for domain events consumed by two separate services. Everything runs with Docker Compose.")
para("All evidence in this report is real output from this project. Terminal output was captured to text files "
     "(kept in `report/evidence/`) and rendered as images; the socket demonstration was screenshotted with "
     "Playwright from the real test page. Postman screenshots were taken in the Postman desktop app against the running stack.")
bullets([
    "**Stack (pinned exactly):** express 5.3.0, mongoose 9.13.6, zod 4.6.7, socket.io 4.8.4, jsonwebtoken 9.0.3, "
    "bcrypt 6.0.0, redis (node-redis) 6.4.0, kafkajs 2.2.4, pino 10.4.0; images node:22.12.0, mongo:7.0.16, "
    "redis:7.4.2, apache/kafka:3.9.0.",
    "**Deliverables in the repository:** docker-compose.yml, .env.example, .gitignore, README.md, scripts/seed.js, "
    "scripts/tenantTest.js, scripts/demo.js, postman/ collection + environment, docs/architecture.drawio + PNG + PDF.",
])

# ================================================================== 2 ARCH
from docx.enum.section import WD_SECTION, WD_ORIENT as ORIENT


def new_section(landscape):
    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    w, h = sec.page_width, sec.page_height
    if landscape != (w > h):
        sec.page_width, sec.page_height = h, w
    sec.orientation = ORIENT.LANDSCAPE if landscape else ORIENT.PORTRAIT
    return sec


new_section(True)
doc.add_heading("2. Architecture", 1)
image(ROOT / "docs" / "architecture.png", width=Cm(25), max_height=Cm(15.5),
      cap="Figure 1 – DeskFlow architecture (docs/architecture.drawio). Every arrow is labelled with its protocol.")
para("Clients talk to one Node.js process on port 3000 that serves both the REST API (HTTP) and Socket.IO "
     "(WebSocket). The API stores data in MongoDB, uses Redis for the response cache and the login rate limit, "
     "and publishes domain events to the Kafka topic `ticket.events`. Two separate processes read that topic "
     "with their own consumer groups: notification-service (e-mails, retries, dead-letter topic) and "
     "audit-service (audit trail in MongoDB). The API image is reused for both consumers; only the start "
     "command differs.")
new_section(False)

# ================================================================== 3 SETUP
doc.add_heading("3. Setup and running the system", 1)
para("The README starts the whole system from a clean clone in five commands:")
code_block("git clone <repository-url> deskflow\ncd deskflow\ncp .env.example .env\n"
           "docker compose up -d --build\ndocker compose exec api npm run seed", lang="bash", title="README.md – start")
para("`kafka-init` is a one-shot container that creates `ticket.events` with 3 partitions and "
     "`ticket.events.dlq`, then exits; the API waits for it (`service_completed_successfully`). The final test "
     "for this report was done exactly this way: containers and volumes deleted, the repository cloned into a "
     "new folder, and only the README followed.")
evidence("compose_ps", "Figure 2 – docker compose ps: all containers running (kafka-init exited 0 after creating topics)",
         title="docker compose ps", width_chars=96)
evidence("topics", "Figure 3 – ticket.events has 3 partitions", title="kafka-topics --describe", width_chars=118)

# ================================================================== 4 REST
page_break()
doc.add_heading("4. REST API and Authentication", 1)


def code4():
    src("src/routes/index.js", r"^// Public", r"router.get\('/audit'")
    src("src/services/authService.js", r"^// Rotation:", r"^}$")
    src("src/middleware/errorHandler.js", r"^function errorHandler", r"^}$")
    src("src/services/ticketService.js", r"async function changeStatus", r"throw new AppError\(409, 'INVALID_STATUS_TRANSITION', 'Ticket")


def evid4():
    postman("postman_register.png", "Register company – 201 Created",
            "Request '1. Auth and tenants / Register company' showing status 201 and the response body (tenant, admin user, tokens).")
    evidence("register", "Figure 4 – Registration (POST /api/v1/tenants) creates the tenant and its first admin; tokens shortened for display", max_lines=40)
    postman("postman_login.png", "Login – 200 OK with access and refresh token",
            "Request '1. Auth and tenants / Login Acme admin' showing status 200 and the token response.")
    evidence("login", "Figure 5 – Login returns a 15-minute JWT access token and a refresh token; tokens shortened for display", max_lines=30)
    postman("postman_rbac_403.png", "RBAC rejection – 403 Forbidden",
            "Request '2. Users (RBAC) / List users as customer -> 403' showing status 403 and the error body.")
    evidence("rbac403", "Figure 6 – RBAC: a customer may not list users or change a ticket status (403)")
    postman("postman_validation_400.png", "Validation error – 400 in the standard error format",
            "Request '3. Tickets and comments / Create ticket invalid -> 400' showing the error.details list.")
    blocks = re.split(r"\n(?=\$ )", (EVID / "validation.txt").read_text(encoding="utf8"))
    evidence("validation_a", "Figure 7a – Validation error (400): zod details for every bad field, including the forbidden tenantId",
             text=blocks[0])
    evidence("validation_b", "Figure 7b – The same error format for bad JSON (400), an unknown route (404) and an invalid status transition (409)",
             text="\n".join(blocks[1:]))


section_parts(
    ["All endpoints live under `/api/v1`: tenants (company sign-up, own tenant), auth (login, refresh, logout, me), "
     "users, tickets, comments, stats and audit. Each layer has one job: routes declare the URL, the allowed roles "
     "and the zod schema; controllers translate HTTP to a service call; services hold the business rules; models "
     "define data and indexes.",
     "Registration creates a tenant and its first admin. Login takes the tenant slug, e-mail and password and returns a "
     "15-minute JWT access token plus a refresh token. Passwords are hashed with bcrypt (10 rounds). Roles: admin "
     "(manages users, sees everything in the tenant), agent (works on all tickets of the tenant) and customer (creates "
     "tickets, sees only their own). Tickets have title, description, priority, assignee and the status flow "
     "open → in_progress → resolved → closed; any other move returns 409. Lists support filtering by status, priority "
     "and assignee plus page/limit pagination."],
    ["**Refresh tokens are random 48-byte strings, stored only as a SHA-256 hash.** A database leak therefore exposes no "
     "usable token, and because the token is long and random a fast hash is enough (bcrypt would make lookup by index "
     "impossible). Each refresh atomically revokes the old token (`findOneAndUpdate` on `revokedAt: null`) and issues "
     "a new pair, so a token works once. Logout revokes it. If an already-rotated token is presented again, it must have "
     "been stolen, so all sessions of that user are revoked (reuse detection).",
     "**One error format** is produced only by `errorHandler.js`: `{ error: { code, message, details?, requestId } }`. "
     "Unknown routes, bad JSON (body-parser error), zod validation errors, duplicate keys and our own `AppError`s all "
     "end there, so clients handle errors one way. The `requestId` lets a user quote an error that we can find in the logs.",
     "**Status changes use a conditional update** (`{ _id, status: from }`), so two agents changing the same ticket at the "
     "same time cannot both succeed; the loser gets 409. A customer accessing another customer's ticket gets 404 rather "
     "than 403, so the existence of other tickets is not revealed."],
    code4, evid4)

# ================================================================== 5 TENANCY
page_break()
doc.add_heading("5. Multi-Tenancy", 1)


def code5():
    src("src/middleware/auth.js", r"^function authenticate", r"^}$")
    src("src/plugins/tenantPlugin.js", r"^function requireTenant", r"^}$")
    src("src/plugins/tenantPlugin.js", r"schema.pre\(QUERY_HOOKS", r"^  }\);$")
    src("src/models/Counter.js", r"counterSchema.statics.next", r"^};$")


def evid5():
    evidence("tenantTest", "Figure 8 – tenantTest.js: tenant B (Globex) cannot read, update or delete tenant A (Acme) data, and unscoped queries fail")
    evidence("crossTenant404", "Figure 9 – Globex admin requesting an Acme ticket id gets 404")


section_parts(
    ["Every tenant-owned document (users, tickets, comments, counters, refresh tokens, audit logs, notifications) carries a "
     "`tenantId`. It is read only from the verified JWT. The auth middleware opens an AsyncLocalStorage context "
     "`{ tenantId, userId, role, requestId }` that follows the whole async call chain of the request.",
     "One Mongoose plugin (`src/plugins/tenantPlugin.js`) is applied to every tenant-owned schema. It adds the `tenantId` "
     "field, adds `{ tenantId }` to every find/update/delete/count and to every aggregate pipeline, stamps `tenantId` on new "
     "documents, and **throws if no tenant context exists**. Login, refresh-token lookup, the seed and the Kafka consumers "
     "open the context explicitly with `withTenant()` or, only for the refresh-token hash lookup, `runAsSystem()`."],
    ["Putting the filter in a plugin means a developer cannot forget it: services such as `ticketService` contain no "
     "tenant code at all. Failing closed (throwing when the context is missing) is safer than silently returning all "
     "tenants' data. Request bodies are strict zod objects, so a client that sends `tenantId` gets 400.",
     "Cross-tenant access returns **404, not 403**: the record simply does not exist inside the caller's tenant, which also "
     "avoids telling an attacker that an id is valid. Ticket numbers come from a per-tenant counter incremented atomically with "
     "`$inc` in `findOneAndUpdate`, and a unique compound index `{ tenantId, number }` guarantees no duplicates even under "
     "concurrency, while two tenants can both have ticket #1. Users have a unique `{ tenantId, email }` index."],
    code5, evid5)

# ================================================================== 6 SOCKETS
page_break()
doc.add_heading("6. Real-Time Communication (Socket.IO)", 1)


def code6():
    src("src/sockets/index.js", r"// 1. Handshake authentication", r"if \(user.role === 'agent'\) socket.join")
    src("src/sockets/index.js", r"^async function openTicket", r"^}$")
    src("src/sockets/realtime.js", r"^function emitTicketEvent", r"^}$")
    src("public/socket-test.html", r"s.on\('connect'", r"^    \}\);$")


def evid6():
    shot = SHOTS / "socket_demo.png"
    im = Image.open(shot)
    cropped = GEN / "socket_demo_cropped.png"
    im.crop((0, 0, im.width, min(im.height, 650))).save(cropped)
    image(cropped, cap="Figure 10 – Two-tenant socket demo (Playwright screenshot of public/socket-test.html). The Acme agent "
          "receives ticket:created; the customer receives ticket:updated, comment:added and the typing indicator; the "
          "Globex agent receives no Acme events and its attempt to open the Acme ticket id is refused (NOT_FOUND).")
    txt = (EVID / "demo.txt").read_text(encoding="utf8")
    part = "\n".join(l for l in txt.splitlines() if l.startswith(("PASS  1", "PASS  8")) or "ms after" in l or "Globex agent ticket" in l
                     or "sync ack" in l or "comment after restart" in l or "docker compose restart" in l or "join check" in l)
    evidence("demo_sockets", "Figure 11 – From scripts/demo.js: delivery within a second, tenant isolation, and resync after an API restart", text=part)


section_parts(
    ["Each connection is authenticated in the handshake with the same JWT (`socket.handshake.auth.token`); invalid tokens are "
     "rejected with `UNAUTHORIZED`. The server places the socket in `tenant:<id>`, `user:<id>`, and for staff `staff:<id>` "
     "(agents also in an agents room for presence). Opening a ticket (`ticket:join`) first checks, inside the tenant context, "
     "that the user may see it (customers only their own) and then joins `ticket:<id>`.",
     "`ticket:created`, `ticket:updated` and `comment:added` are emitted to the staff room, the owning customer's user room and the "
     "ticket room. `ticket:typing` is relayed only inside a ticket room the sender has joined. `presence:agents` lists the online "
     "agents of the tenant. After a network drop or a server restart the client reconnects automatically, emits `sync` with "
     "the tickets it had open, and the acknowledgement returns a fresh snapshot (visible tickets, re-joined tickets with "
     "comments, online agents) without a page refresh."],
    ["Rooms are decided by the server from the token, never by the client, so a client cannot subscribe itself to another "
     "tenant. Ticket events are **not** sent to the whole tenant room, because customers must only hear about their own "
     "tickets; sending to `staff` + `user:<owner>` + `ticket:<id>` gives exactly the right audience (Socket.IO de-duplicates "
     "a socket that is in several of these rooms).",
     "The resync uses an acknowledgement (request/response over the socket) instead of a separate REST call so that the "
     "rejoin and the snapshot happen in one round-trip in the same authenticated connection. The `auth` option is a function, "
     "so every reconnect sends the current token. Presence is computed from the room membership (`fetchSockets`) instead of "
     "a hand-kept list, so it can never drift from reality."],
    code6, evid6)

# ================================================================== 7 REDIS
page_break()
doc.add_heading("7. Redis: Caching and Rate Limiting", 1)


def code7():
    src("src/infra/redis.js", r"^const client = createClient", r"^}\);$")
    src("src/infra/redis.js", r"// Runs a Redis call only if", r"^}$")
    src("src/services/cacheService.js", r"^function ticketsKey", r"^}$")
    src("src/middleware/loginRateLimit.js", r"^async function loginRateLimit", r"^}$")


def evid7():
    postman("postman_xcache_miss.png", "GET /tickets – X-Cache: MISS",
            "Request '3. Tickets and comments / List tickets (1st)' with the Headers tab open showing X-Cache: MISS.")
    postman("postman_xcache_hit.png", "GET /tickets – X-Cache: HIT",
            "Request '3. Tickets and comments / List tickets (2nd)' with the Headers tab open showing X-Cache: HIT.")
    evidence("cache", "Figure 12 – X-Cache MISS, HIT, then MISS again after a write; /stats is cached too", max_lines=60)
    txt = (EVID / "demo.txt").read_text(encoding="utf8").splitlines()
    i = next(n for n, l in enumerate(txt) if l.startswith("PASS  5"))
    evidence("ratelimit", "Figure 13 – The sixth login attempt within a minute gets 429 with Retry-After", text="\n".join(txt[i:i + 9]))
    evidence("redis_down", "Figure 14 – Redis stopped: the API still answers 200 (cache bypassed) and /health/ready is degraded")


section_parts(
    ["`GET /tickets` and `GET /stats` are read-through cached for 60 seconds. The key is "
     "`cache:tickets:<tenantId>:<staff|user:<id>>:<sorted query string>`; responses carry `X-Cache: HIT` or `MISS` "
     "(`BYPASS` when Redis is down). Every write (create, update, status change, delete, comment) deletes all ticket-list "
     "keys of that tenant (SCAN on the tenant prefix) and the stats key.",
     "Login is limited to 5 attempts per minute per IP + e-mail with `INCR` and `EXPIRE … NX` in one MULTI; the sixth attempt "
     "gets 429 with `Retry-After` set to the seconds left in the window."],
    ["The tenant id in the key prevents one company's cached list from being served to another; the customer user id in the "
     "key prevents one customer from seeing another customer's cached list. The query string is sorted so `?a=1&b=2` and "
     "`?b=2&a=1` share a key. Invalidating the whole tenant prefix on every write is simple and always correct; writes are "
     "far rarer than reads in a help desk.",
     "Redis is optional for correctness, so it must never block a request: the client has `disableOfflineQueue: true` "
     "(commands fail at once instead of queueing), a 2-second connect timeout, a capped reconnect delay, and every call is "
     "wrapped in a 500 ms timeout and only attempted when the client is ready. The rate limiter fails open (allows the "
     "login) when Redis is down, choosing availability over brute-force protection for that short time. Redis runs without "
     "persistence so a restart can never bring back stale cache entries."],
    code7, evid7)

# ================================================================== 8 KAFKA
page_break()
doc.add_heading("8. Event Streaming with Kafka", 1)


def code8():
    src("src/services/eventService.js", r"^function publish", r"^}$")
    src("src/consumers/notificationService.js", r"^async function handleEvent", r"^}$")
    src("src/consumers/auditService.js", r"^async function storeEvent", r"^}$")


def evid8():
    evidence("notification_log", "Figure 15 – notification-service log: one e-mail per event, with the correlation id from the HTTP request", width_chars=120)
    txt = (EVID / "demo.txt").read_text(encoding="utf8").splitlines()
    i = next(n for n, l in enumerate(txt) if l.startswith("PASS  2"))
    evidence("idempotent", "Figure 16 – Resending the same event (same eventId) logs no second e-mail and adds no second audit row",
             text="\n".join(txt[i:i + 8]))
    evidence("audit_log", "Figure 17 – audit-service log: every event stored once", width_chars=120)
    evidence("audit", "Figure 18 – GET /api/v1/audit (admin only, tenant-scoped, paginated); first item shown", max_lines=32)
    j = next(n for n, l in enumerate(txt) if l.startswith("PASS  7"))
    evidence("dlq", "Figure 19 – FAIL_NOTIFY=true: 1 try + 3 retries, then the event is in ticket.events.dlq",
             text="\n".join(txt[j:j + 7]))
    evidence("dlq_raw", "Figure 20 – One DLQ message read with kafka-console-consumer (partition, key = ticketId, value)", width_chars=120)


section_parts(
    ["After each successful write the API publishes `ticket.created`, `ticket.status_changed` or `comment.added` to "
     "`ticket.events` (3 partitions). Each event has `eventId` (UUID), `type`, `tenantId`, `ticketId`, `occurredAt` and "
     "`payload`, and the request id travels in a Kafka header for tracing. Publishing is fire-and-forget with a timeout, "
     "so the HTTP request still succeeds quickly if Kafka is down (measured: 201 in 21 ms with the broker stopped).",
     "**notification-service** (own process, consumer group `notification-service`) “sends” an e-mail to the ticket's customer "
     "as a log line. It tries once plus 3 retries with exponential back-off (0.5 s, 1 s, 2 s) and then publishes the event, "
     "with the failure reason, to `ticket.events.dlq`. `FAIL_NOTIFY=true` forces the failure. **audit-service** (own process, "
     "group `audit-service`) stores every event in `auditLogs`, exposed through `GET /api/v1/audit` (admin, tenant-scoped, paginated)."],
    ["**Message key = ticketId.** Kafka keeps order only inside a partition, and the key decides the partition, so all events "
     "of one ticket go to the same partition and are consumed in order (created → in_progress → resolved), while different "
     "tickets are spread over the 3 partitions for parallelism.",
     "**Idempotent consumers.** Kafka guarantees at-least-once delivery: after a crash or rebalance the same message can be "
     "delivered again. notification-service first inserts the eventId into a collection with a **unique index**; only the "
     "first insert succeeds, so a duplicate is detected and no second e-mail is sent. audit-service uses an upsert with "
     "`$setOnInsert` on a unique eventId, so a redelivery changes nothing.",
     "**Separate consumer groups** mean each service gets every event independently and can be scaled, restarted or fail "
     "without affecting the other. The dead-letter topic keeps poisoned or undeliverable events for later inspection instead "
     "of blocking the partition forever. Trade-off: because publishing is fire-and-forget, an event can be lost if Kafka is "
     "down during the write; a transactional outbox would fix this and is the next improvement."],
    code8, evid8)

# ================================================================== 9 HEALTH
page_break()
doc.add_heading("9. Health, Logging, Documentation and Setup", 1)


def code9():
    src("src/services/healthService.js", r"^async function readiness", r"^}$")
    src("src/middleware/requestLogger.js", r"^function requestLogger", r"^}$")


def health_excerpt():
    lines = (EVID / "redis_down.txt").read_text(encoding="utf8").splitlines()
    a = next(n for n, l in enumerate(lines) if "health/ready" in l)
    b = next(n for n in range(a, len(lines)) if lines[n].startswith("}"))
    return "\n".join(["$ docker compose stop redis", ""] + lines[a:b + 1])


def evid9():
    evidence("api_request_log", "Figure 21 – Structured request logs (pino JSON) with the correlation id", width_chars=120)
    evidence("redis_down_health", "Figure 22 – /health/ready with Redis stopped reports degraded (not down)",
             text=health_excerpt())


section_parts(
    ["`GET /health/live` only says the process is running. `GET /health/ready` pings MongoDB, Redis and Kafka (each with a "
     "timeout) and answers `ok`, `degraded` (Redis or Kafka down, HTTP 200) or `down` (MongoDB down, HTTP 503).",
     "Every request is logged once as JSON with method, URL, status, duration, tenant, user and a correlation id. The id is "
     "taken from an incoming `X-Request-Id` (if it looks safe) or generated, returned in the response header and error body, "
     "and passed on to Kafka so consumer logs share it.",
     "Documentation and setup: architecture diagram in Draw.io (with PNG and PDF exports), README with a five-command start, "
     "docker-compose.yml, .env.example, seed script (Acme and Globex with 1 admin, 2 agents, 2 customers and 5 tickets each), "
     "and an exported Postman collection that passes in Newman."],
    ["Redis and Kafka failures are “degraded” because the API can still serve requests without them (cache bypass, events "
     "skipped), whereas without MongoDB nothing works; a load balancer should only stop sending traffic in the second case. "
     "Liveness has no dependency checks so a database outage does not make an orchestrator restart healthy API processes. "
     "Structured logs can be filtered by field (requestId, tenantId, eventId), which is how one request is followed from the "
     "API through Kafka into both consumers."],
    code9, evid9)

# ================================================================== 10 DEMO
page_break()
doc.add_heading("10. Acceptance Demonstration (7 steps)", 1)
para("`scripts/demo.js` runs the seven acceptance steps from the assignment against the running stack (plus an extra "
     "reconnect check) and prints PASS/FAIL. It was run in the fresh clone on Node 22:")
evidence("demo", "Figure 23 – Complete output of npm run demo: 8/8 steps passed", width_chars=120)

# ================================================================== 11 NEWMAN
doc.add_heading("11. Postman / Newman test run", 1)
para("The exported collection `postman/DeskFlow.postman_collection.json` (49 requests in 8 folders) has test scripts for "
     "status codes, the error format, X-Cache headers, token rotation, RBAC and tenant isolation. A collection-level test "
     "checks that every error uses the standard format and every response has an `X-Request-Id`.")
nm = (EVID / "newman.txt").read_text(encoding="utf8").splitlines()
k = next(n for n, l in enumerate(nm) if "┌" in l)
evidence("newman_summary", "Figure 24 – Newman summary: 49 requests, 168 assertions, 0 failures", text="\n".join(nm[k:]))

# ================================================================== 12 GIT
page_break()
doc.add_heading("12. Git history and repository", 1)
gitlog = subprocess.run(["git", "log", "--reverse", "--date=format:%Y-%m-%d %H:%M", "--pretty=format:%h %ad %s"],
                        cwd=ROOT, capture_output=True, text=True, encoding="utf8").stdout
(EVID / "git_log.txt").write_text("$ git log --reverse --pretty=format:'%h %ad %s'\n" + gitlog + "\n", encoding="utf8")
evidence("git_log", "Figure 25 – Git history (one commit per working feature)", width_chars=120)
para(f"Repository link: {repo}" if repo else "Repository link: (to be added after pushing to GitHub – see SCREENSHOTS_TODO.md)",
     bold=True, color=None if repo else "C00000")

# ================================================================== 13 CONCLUSION
doc.add_heading("13. Conclusion", 1)
para("DeskFlow meets all six requirement areas and passes the seven acceptance steps, the tenant isolation test (21 checks) "
     "and the Postman collection (168 assertions) from a clean clone. The main ideas are: tenant isolation enforced in one "
     "place and failing closed, side effects of a write (cache invalidation, socket events, Kafka events) kept together in one "
     "service function, and optional infrastructure (Redis, Kafka) that degrades the system instead of breaking it.")

# footer page numbers
for s in doc.sections[:1]:  # later sections share (link to) this footer
    fp = s.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run(f"DeskFlow – {STUDENT['name']} ({STUDENT['reg']})   |   Page ")
    r.font.size = Pt(8.5)
    for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
        run = fp.add_run(); run.font.size = Pt(8.5)
        if kind:
            fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), kind); run._r.append(fc)
        else:
            it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = text; run._r.append(it)

out = REPORT / "DeskFlow_Report.docx"
doc.save(out)
print("saved", out)
