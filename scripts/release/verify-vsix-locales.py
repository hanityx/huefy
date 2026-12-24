"""Verify locale resources inside the actual, already-built .vsix (no network)."""
import argparse
import hashlib
import json
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
import re
import subprocess
from urllib.parse import urlsplit
from zipfile import ZipFile


class EntryAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" or (tag == "link" and attrs.get("rel") in {"stylesheet", "modulepreload"}):
            raw = attrs.get("src", attrs.get("href", ""))
            parsed = urlsplit(raw)
            if not parsed.scheme and not parsed.netloc and parsed.path:
                self.paths.append(str(PurePosixPath(parsed.path.lstrip("/"))))


@lru_cache(maxsize=1)
def source_witnesses():
    helper = Path(__file__).with_name("locale-witnesses.mjs")
    result = subprocess.run(
        ["node", str(helper)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return json.loads(result.stdout)


def verify(vsix):
    with ZipFile(vsix) as archive:
        files = set(archive.namelist())
        def read(path):
            return archive.read("extension/" + path)
        def strings(path):
            return json.loads(read(path))

        entries = EntryAssets()
        entries.feed(read("dist/index.html").decode("utf-8"))
        if not entries.paths or not any(p.endswith(".js") for p in entries.paths):
            raise ValueError("No local JavaScript entry in the packaged WebView")
        for asset in entries.paths:
            if "extension/dist/" + asset not in files:
                raise ValueError("Missing packaged WebView asset: " + asset)
        witnesses = source_witnesses()
        expected = set()
        for tag in witnesses:
            suffix = "" if tag == "en" else "." + tag.lower()
            expected.update(prefix + suffix + ".json" for prefix in ["package.nls", "l10n/bundle.l10n"])
        actual = {p.removeprefix("extension/") for p in files if re.fullmatch(
            r"extension/(?:package\.nls|l10n/bundle\.l10n)(?:\.[^/]+)?\.json", p, re.IGNORECASE)}
        if actual != expected:
            raise ValueError(f"Locale file set differs: missing={sorted(expected-actual)}, extra={sorted(actual-expected)}")
        manifests = {}
        for tag in witnesses:
            suffix = "" if tag == "en" else "." + tag.lower()
            for prefix in ["package.nls", "l10n/bundle.l10n"]:
                catalog = strings(prefix + suffix + ".json")
                en = strings(prefix + ".json")
                if set(catalog) != set(en):
                    raise ValueError(f"{prefix} {tag}: keys differ")
                for key, val in catalog.items():
                    if not isinstance(val, str) or not val.strip():
                        raise ValueError(f"{prefix} {tag}: empty {key}")
                    if sorted(re.findall(r"\{\d+\}", val)) != sorted(re.findall(r"\{\d+\}", en[key])):
                        raise ValueError(f"{prefix} {tag}: arguments differ for {key}")
            manifests[tag] = strings("package.nls" + suffix + ".json")["command.studio"]
        js = "\n".join(archive.read(f).decode("utf-8") for f in files
                       if f.startswith("extension/dist/") and f.endswith(".js"))
        if any(endpoint in js for endpoint in ("/auth/v1/", "/api/publish", "/api/theme-delete")):
            raise ValueError("Web-only endpoints in the packaged WebView")
        # Vite may preserve literals or emit Unicode escapes. Decode only those escapes.
        js = re.sub(r"\\u([a-fA-F0-9]{4})", lambda m: chr(int(m.group(1), 16)), js)
        for tag, labels in witnesses.items():
            for label in labels:
                if label not in js:
                    raise ValueError(f"Missing Studio copy for {tag} in packaged JavaScript: {label}")
        manifest = strings("package.json")
        if manifest["contributes"].get("themes"):
            raise ValueError("Studio must not offer a placeholder color theme")
        return {
            "sha256": hashlib.sha256(vsix.read_bytes()).hexdigest(),
            "bytes": vsix.stat().st_size, "commandPalette": manifests,
            "runtimeMessagesPerLanguage": len(strings("l10n/bundle.l10n.json")),
            "manifestMessagesPerLanguage": len(strings("package.nls.json")),
            "webviewEntrypointAssets": entries.paths,
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vsix", type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.vsix), indent=2, ensure_ascii=False))
