"""Exercise the independent verifier on selected, modified copies of a complete release artifact."""
import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

sys.dont_write_bytecode = True

spec = importlib.util.spec_from_file_location("locale_verifier", Path(__file__).with_name("verify-vsix-locales.py"))
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


def exercise(vsix):
    verifier.verify(vsix)
    cases = {
        "orphan-manifest": (set(), ["package.nls.qaa.json"]),
        "orphan-host-bundle": (set(), ["l10n/bundle.l10n.qaa.json"]),
        "both-unregistered": (set(), ["package.nls.qaa.json", "l10n/bundle.l10n.qaa.json"]),
        "wrong-case": ({"package.nls.zh-cn.json"}, ["package.nls.zh-CN.json"]),
        "missing-supported": ({"l10n/bundle.l10n.ko.json"}, []),
    }
    with TemporaryDirectory() as temp, ZipFile(vsix) as source:
        for name, (removed, added) in cases.items():
            candidate = Path(temp, name + ".vsix")
            with ZipFile(candidate, "w") as target:
                for row in source.infolist():
                    if row.filename.removeprefix("extension/") not in removed:
                        target.writestr(row.filename, source.read(row.filename), compress_type=row.compress_type)
                for filename in added:
                    target.writestr("extension/" + filename, "{}")
            try:
                verifier.verify(candidate)
            except ValueError as error:
                if "Locale file set differs" not in str(error):
                    raise
                print("PASS " + name)
            else:
                raise AssertionError(name + ": verifier accepted an invalid artifact")
        candidate = Path(temp, "wrong-entry.vsix")
        with ZipFile(candidate, "w") as target:
            for row in source.infolist():
                target.writestr(row.filename, source.read(row.filename), compress_type=row.compress_type)
            target.writestr("extension/dist/assets/unused.js", 'fetch("/api/publish")')
        try:
            verifier.verify(candidate)
        except ValueError as error:
            if "Web-only endpoints" not in str(error):
                raise
        else:
            raise AssertionError("packaging public routes in the WebView must fail")
        # Future registration: a new declared locale must ship manifest + notices + functional Studio.
        future = {**verifier.source_witnesses(), "qaa": ["Apply [QA]", "Studio unavailable [QA]"]}
        real_entry = verifier.verify(vsix)["webviewEntrypointAssets"]
        entry = "extension/dist/" + next(path for path in real_entry if path.endswith(".js"))
        for complete in [False, True]:
            candidate = Path(temp, "future-" + str(complete) + ".vsix")
            with ZipFile(candidate, "w") as target:
                for row in source.infolist():
                    data = source.read(row.filename)
                    if row.filename == entry and complete:
                        data += ("\n/* " + json.dumps(future["qaa"]) + " */").encode()
                    target.writestr(row.filename, data, compress_type=row.compress_type)
                for prefix in ["package.nls", "l10n/bundle.l10n"]:
                    target.writestr("extension/" + prefix + ".qaa.json", source.read("extension/" + prefix + ".json"))
            with patch.object(verifier, "source_witnesses", return_value=future):
                if complete:
                    assert "qaa" in verifier.verify(candidate)["commandPalette"]
                    print("PASS registered extra language with all three surfaces")
                else:
                    try:
                        verifier.verify(candidate)
                    except ValueError as error:
                        if "Missing Studio copy for qaa" not in str(error):
                            raise
                        print("PASS registered extra language without Studio is rejected")
                    else:
                        raise AssertionError("registered extra language lacked its Studio copy")
    print(f"PASS complete archive + {len(cases) + 3} release regressions")


if __name__ == "__main__":
    exercise(Path(sys.argv[1]))
