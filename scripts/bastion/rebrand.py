#!/usr/bin/env python3
"""Turn a checkout of the ServerOS panel into Bastion. Safe to run again after pulling upstream.

    python3 -I scripts/bastion/rebrand.py

What it does:
- renames the product "ServerOS" to "Bastion" in every tracked text file, so the
  interface, emails, translations and tests agree. Lower-case `serveros` names (config
  keys, SERVEROS_* settings, the serverosd daemon, /opt/serveros, serveros-panel) are
  how the panel talks to the unmodified upstream daemon and installer, so they stay;
- points links at Bastion's repository instead of ServerOS's site, Discord and docs,
  turns off the daily usage ping, the donate/licence prompts and upstream update checks;
- swaps the logo, icons and brand colour for Bastion's;
- removes what only makes sense for ServerOS Cloud Ltd (the iOS app, the CLA, their
  governance and trademark pages, release workflows) and writes Bastion's own README,
  NOTICE and security policy from scripts/bastion/pages.

The AGPL licence and ServerOS Cloud Ltd's copyright stay, as the licence requires.
"""

from __future__ import annotations

import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import icons  # noqa: E402

REPO = "https://github.com/dadiengalfred/Bastion"
DOCS = f"{REPO}/tree/main/docs"
INSTALL_URL = "https://raw.githubusercontent.com/dadiengalfred/Bastion/main/scripts/bastion/install.sh"

# Kept verbatim: the licence, Bastion's own files, and files written from scripts/bastion/pages.
SKIP = ("LICENSE", "README.md", "NOTICE.md", ".github/SECURITY.md", ".github/ISSUE_TEMPLATE/config.yml", "scripts/bastion/")

REMOVE = [
    "mobile",
    ".github/assets",
    ".github/AI_POLICY.md",
    ".github/CLA.md",
    ".github/CODEOWNERS",
    ".github/CODE_OF_CONDUCT.md",
    ".github/scripts",
    ".github/CONTRIBUTING.md",
    ".github/DISCUSSION_TEMPLATE",
    ".github/GOVERNANCE.md",
    ".github/LICENSING.md",
    ".github/MAINTAINER_PATHS",
    ".github/SUPPORT.md",
    ".github/TRADEMARKS.md",
    ".github/TRUSTED",
    ".github/pull_request_template.md",
    ".github/workflows/cla.yml",
    ".github/workflows/downloads-badge.yml",
    ".github/workflows/pr-ready.yml",
    ".github/workflows/release.yml",
    ".github/workflows/scorecard.yml",
    ".github/workflows/self-hosted-image.yml",
]

# Applied before the rename, to every renamed file.
URLS = [
    (re.compile(r"https://serveros\.com/panel\.sh"), INSTALL_URL),
    (re.compile(r"https://raw\.githubusercontent\.com/serveroshq/panel/main/docker/self-hosted/install\.sh"), INSTALL_URL),
    (re.compile(r"api\.github\.com/repos/serveroshq/panel(?![\w-])"), "api.github.com/repos/dadiengalfred/Bastion"),
    (re.compile(r"https://github\.com/serveroshq/panel(?![\w-])"), REPO),
]

NAME = re.compile(r"ServerOS")

# After the rename, statements about ServerOS's own company, hosted service, signing key and
# official image go back to naming them, and the paid features (only in ServerOS's commercial
# panel-ee package) stop promising a "Bastion license" that doesn't exist.
PHRASES = [
    ("Bastion Cloud", "ServerOS Cloud"),
    ("built by Bastion", "built by ServerOS"),
    ("The key Bastion signs daemon releases with", "The key ServerOS signs daemon releases with"),
    ("Bastion Business license", "paid-edition license"),
    ("a Bastion license", "the paid edition"),
]
ALLOWED = re.compile(r"ServerOS Cloud|built by ServerOS|The key ServerOS signs")

# Brand blue and its hover, gradient and dark-mode shades, to Bastion orange.
COLOURS = {
    "4455d9": "f05a28",
    "5163e0": "f26a3a",
    "5a6be4": "f4794d",
    "4a5bdc": "e9521f",
    "3646c9": "d4461a",
    "5566e3": "f3703f",
    "8c98ff": "ff9a73",
}
COLOUR = re.compile(r"#(" + "|".join(COLOURS) + r")\b", re.I)
COLOUR_RGB = re.compile(r"rgb\(68 85 217\b")

# Exact edits after the rename: (file, old, new). Each must apply or already be applied.
EDITS = [
    ("config/serveros.php", "env('SERVEROS_DISCORD_URL', 'https://discord.gg/serveros')", "env('SERVEROS_DISCORD_URL')"),
    ("config/serveros.php", "(bool) env('SERVEROS_SUPPORT_ASK', true)", "(bool) env('SERVEROS_SUPPORT_ASK', false)"),
    ("config/serveros.php", "env('SERVEROS_DONATE_URL', 'https://serveros.com/donate')", "env('SERVEROS_DONATE_URL', '')"),
    ("config/serveros.php", "env('SERVEROS_LICENSE_URL', 'https://serveros.com/settings/licenses')", "env('SERVEROS_LICENSE_URL', '')"),
    ("config/serveros.php", "(int) env('SERVEROS_LICENSE_PRICE_10', 19_900)", "(int) env('SERVEROS_LICENSE_PRICE_10', 0)"),
    ("config/serveros.php", "(int) env('SERVEROS_LICENSE_PRICE_50', 99_900)", "(int) env('SERVEROS_LICENSE_PRICE_50', 0)"),
    ("config/serveros.php", "(int) env('SERVEROS_LICENSE_PRICE_250', 399_900)", "(int) env('SERVEROS_LICENSE_PRICE_250', 0)"),
    ("config/serveros.php", "(bool) env('SERVEROS_TELEMETRY', true)", "(bool) env('SERVEROS_TELEMETRY', false)"),
    # Settings › License sells ServerOS's licence and their official image; hidden unless asked for.
    (
        "config/serveros.php",
        "    'license' => [\n        'url'",
        "    'license' => [\n        'offer' => (bool) env('SERVEROS_LICENSE_OFFER', false),\n        'url'",
    ),
    (
        "app/Support/Licensing/CommunityLicense.php",
        "return Edition::selfHosted() && ! app(Extensions::class)->hasSettingsItem('license');",
        "return (bool) config('serveros.license.offer', false) && Edition::selfHosted() && ! app(Extensions::class)->hasSettingsItem('license');",
    ),
    ("app/Support/Docs/DocsUrl.php", "'https://docs.serveros.com'", f"'{DOCS}'"),
    (
        "app/Support/Docs/DocsUrl.php",
        ": self::PUBLIC.'/'.rawurlencode($section).'/'.rawurlencode($page);",
        ": self::PUBLIC;",
    ),
    ("app/Support/Monitors/MonitorProbe.php", "(+https://serveros.com)", f"(+{REPO})"),
    ("app/Support/Workflows/AgentSpec.php", '<a href="https://serveros.com">Bastion</a>', f'<a href="{REPO}">Bastion</a>'),
    # The install MCP installs Bastion from this repository, not ServerOS's image.
    ("app/Mcp/Install/PanelReleases.php", "public const REPO = 'serveroshq/panel';", "public const REPO = 'dadiengalfred/Bastion';"),
    ("app/Mcp/Install/PanelReleases.php", "public const IMAGE = 'ghcr.io/serveroshq/panel';", "public const IMAGE = 'localhost/bastion-panel';"),
    (
        "tests/Feature/CommunityLicenseTest.php",
        "    config(['serveros.edition' => $edition]);\n    app()->forgetInstance(Entitlements::class);",
        "    config(['serveros.edition' => $edition, 'serveros.license.offer' => true]);\n    app()->forgetInstance(Entitlements::class);",
    ),
    # Tests cover the ping, the donate/licence offer and the Discord link with upstream's values;
    # the shipped defaults (above) keep them off.
    (
        "phpunit.xml",
        '        <env name="DB_CONNECTION" value="sqlite"/>\n',
        '        <env name="DB_CONNECTION" value="sqlite"/>\n'
        '        <env name="SERVEROS_TELEMETRY" value="true"/>\n'
        '        <env name="SERVEROS_SUPPORT_ASK" value="true"/>\n'
        '        <env name="SERVEROS_LICENSE_OFFER" value="true"/>\n'
        '        <env name="SERVEROS_DONATE_URL" value="https://serveros.com/donate"/>\n'
        '        <env name="SERVEROS_LICENSE_URL" value="https://serveros.com/settings/licenses"/>\n'
        '        <env name="SERVEROS_LICENSE_PRICE_10" value="19900"/>\n'
        '        <env name="SERVEROS_LICENSE_PRICE_50" value="99900"/>\n'
        '        <env name="SERVEROS_LICENSE_PRICE_250" value="399900"/>\n'
        '        <env name="SERVEROS_DISCORD_URL" value="https://discord.gg/serveros"/>\n',
    ),
    ("tests/Feature/DocsUrlTest.php", "->toBe('https://docs.serveros.com/guides/api')", f"->toBe('{DOCS}')"),
    # The daemon is upstream's and still says "ServerOS" in this error, so match both.
    (
        "app/Http/Controllers/MachineFileController.php",
        "directories Bastion may reach",
        "directories (?:Bastion|Server(?:OS)) may reach",
    ),
]

MARK_SVG = (
    '<svg width="16" height="17.33" viewBox="10 9 12 13" fill="none" xmlns="http://www.w3.org/2000/svg">\n'
    '<path d="M10 22V12l6-3 6 3v10h-4v-5h-4v5z" fill="currentColor"/>\n'
    "</svg>\n"
)
LOGO_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">\n'
    "  <title>Bastion</title>\n"
    '  <circle cx="16" cy="16" r="16" fill="#f05a28"/>\n'
    '  <path d="M10 22V12l6-3 6 3v10h-4v-5h-4v5z" fill="#ffffff"/>\n'
    "</svg>\n"
)
SVGS = {
    "resources/js/components/dash/assets/serveros-mark.svg": MARK_SVG,
    "public/favicon-local.svg": LOGO_SVG,
}


def sort_lang(path: pathlib.Path) -> bool:
    """Order a translation file as `composer lang:sort` does (keys by byte, strcmp), moving
    whole lines so every string keeps its exact encoding. Renamed keys sort differently."""
    import json

    text = path.read_text(encoding="utf-8")
    lines = text.split("\n")
    if len(lines) < 4 or lines[0] != "{" or lines[-2] != "}" or lines[-1] != "":
        return False
    entries = [line.rstrip(",") for line in lines[1:-2]]
    keyed = sorted(entries, key=lambda e: next(iter(json.loads("{" + e + "}"))).encode("utf-8"))
    new = "{\n" + ",\n".join(keyed) + "\n}\n"
    if new != text:
        path.write_text(new, encoding="utf-8")
        return True
    return False


def tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return [p for p in out.decode().split("\0") if p]


def skipped(path: str) -> bool:
    return any(path == s or (s.endswith("/") and path.startswith(s)) for s in SKIP)


def transform(path: str, text: str) -> str:
    for pattern, repl in URLS:
        text = pattern.sub(repl, text)
    text = NAME.sub("Bastion", text)
    for old, new in PHRASES:
        text = text.replace(old, new)
    if path.endswith((".css", ".vue", ".ts")):
        text = COLOUR.sub(lambda m: "#" + COLOURS[m.group(1).lower()], text)
        text = COLOUR_RGB.sub("rgb(240 90 40", text)
    return text


def main() -> int:
    counts = {"removed": 0, "renamed": 0, "edits": 0, "svgs": 0, "icons": 0, "lang": 0, "pages": 0}

    for rel in REMOVE:
        p = ROOT / rel
        if p.is_dir():
            shutil.rmtree(p)
            counts["removed"] += 1
        elif p.exists():
            p.unlink()
            counts["removed"] += 1

    for rel in tracked():
        p = ROOT / rel
        if skipped(rel) or not p.is_file() or p.is_symlink():
            continue
        raw = p.read_bytes()
        if b"\0" in raw[:8000]:
            continue
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        new = transform(rel, text)
        if new != text:
            p.write_text(new, encoding="utf-8")
            counts["renamed"] += 1

    for rel, old, new in EDITS:
        p = ROOT / rel
        text = p.read_text(encoding="utf-8")
        # An edit whose new text contains the old one counts as done once the new text is there.
        done = new in text and (old in new or old not in text)
        if done:
            continue
        if old in text:
            p.write_text(text.replace(old, new), encoding="utf-8")
            counts["edits"] += 1
        else:
            print(f"error: {rel}: neither the original nor the edited text is there; upstream changed it", file=sys.stderr)
            return 1

    for rel, svg in SVGS.items():
        p = ROOT / rel
        if not p.exists() or p.read_text(encoding="utf-8") != svg:
            p.write_text(svg, encoding="utf-8")
            counts["svgs"] += 1

    counts["icons"] = icons.apply(ROOT)
    counts["lang"] = sum(sort_lang(p) for p in sorted((ROOT / "lang").glob("*.json")))

    pages = HERE / "pages"
    for src in sorted(pages.rglob("*")):
        if src.is_file():
            dest = ROOT / src.relative_to(pages)
            if not dest.exists() or dest.read_bytes() != src.read_bytes():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dest)
                counts["pages"] += 1

    found = subprocess.run(
        ["git", "grep", "-l", "ServerOS", "--", "."] + [f":!{s}" for s in SKIP],
        cwd=ROOT, capture_output=True, text=True,
    ).stdout.split()
    left = [f for f in found if "ServerOS" in ALLOWED.sub("", (ROOT / f).read_text(encoding="utf-8"))]
    print(" ".join(f"{k}={v}" for k, v in counts.items()))
    if left:
        print("still says ServerOS:", *left, sep="\n  ")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
