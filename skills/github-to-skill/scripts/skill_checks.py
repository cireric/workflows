"""Read-only local checks. Never fetch, install, or execute candidate commands."""
import argparse
from datetime import date
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
from urllib.parse import unquote, urlsplit


def repository_url(value):
    # Full matching avoids urlsplit silently removing control characters.
    match = re.fullmatch(
        r"https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9_.-]+)/?",
        value,
        re.IGNORECASE,
    )
    if not match:
        raise ValueError("Expected HTTPS GitHub repository root without credentials, ref, query or fragment")
    owner, repo = match.groups()
    if owner.endswith("-") or "--" in owner:
        raise ValueError("Invalid GitHub owner name")
    if repo.endswith(".git"):
        repo = repo[:-4]
    if not repo or repo in {".", ".."} or len(repo) > 100:
        raise ValueError("Invalid repository name")
    return f"https://github.com/{owner}/{repo}"


def skill_name(value):
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value) or len(value) > 64:
        raise ValueError("Skill name must be 1–64 lowercase alphanumeric/hyphen characters")
    return value


def reject_links(path):
    for part in (path, *path.parents):
        if part.is_symlink() or (
            part.exists() and getattr(part.lstat(), "st_file_attributes", 0)
            & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
        ):
            raise ValueError(f"Symlink/junction/reparse point is not permitted: {part}")


def preflight(output, name):
    skill_name(name)
    parent = Path(os.path.abspath(output))
    reject_links(parent)
    if parent.exists() and not parent.is_dir():
        raise ValueError("Output parent is not a directory")
    target = parent / name
    if os.path.lexists(target):
        raise ValueError(f"Target already exists; choose another location: {target}")
    return str(target)


def upstream_path(value):
    if not isinstance(value, str) or not value or re.search(r"[\\:#?\x00-\x1f]", value):
        raise ValueError("Invalid upstream relative path")
    parts = value.split("/")
    if PurePosixPath(value).is_absolute() or any(p in {"", ".", ".."} for p in parts):
        raise ValueError("Upstream paths must stay repository-relative")
    return value


def nonempty(obj, keys):
    if not isinstance(obj, dict) or any(not isinstance(obj.get(k), str) or not obj[k].strip() for k in keys):
        raise ValueError(f"Required nonempty text fields: {', '.join(keys)}")


def check_source(data):
    if not isinstance(data, dict) or type(data.get("schema_version")) is not int or data["schema_version"] != 1:
        raise ValueError("Expected source schema_version 1")
    nonempty(data, ("repository", "revision", "captured_at"))
    repository_url(data["repository"])
    if not re.fullmatch(r"[0-9a-fA-F]{40}", data["revision"]):
        raise ValueError("Expected full 40-character commit SHA (authenticity needs remote review)")
    date.fromisoformat(data["captured_at"])
    license_info = data.get("license")
    nonempty(license_info, ("id", "path", "usage", "obligations"))
    if license_info["id"].strip().upper() in {"UNKNOWN", "NOASSERTION", "NONE", "UNLICENSED"}:
        raise ValueError("Unresolved license blocks construction")
    upstream_path(license_info["path"])
    files = data.get("files")
    if not isinstance(files, list) or not files:
        raise ValueError("At least one source file is required")
    paths = set()
    for item in files:
        nonempty(item, ("path", "purpose"))
        paths.add(upstream_path(item["path"]))
    runtime = data.get("runtime")
    if not isinstance(runtime, dict):
        raise ValueError("runtime must describe platforms and dependencies")
    platforms = runtime.get("platforms")
    if not isinstance(platforms, list) or not platforms or any(not isinstance(p, str) or not p.strip() for p in platforms):
        raise ValueError("runtime.platforms must be a nonempty text list")
    dependencies = runtime.get("dependencies")
    if not isinstance(dependencies, list):
        raise ValueError("runtime.dependencies must be a list")
    for dep in dependencies:
        nonempty(dep, ("name", "version", "check", "evidence"))
        if dep["evidence"] not in paths:
            raise ValueError("Dependency evidence must reference a listed source file")


def creator_path(explicit=None):
    # The agent selects a reviewed provider via its catalog; do not guess vendor paths.
    return Path(explicit).resolve() / "scripts" / "quick_validate.py" if explicit else None


def validate(root, candidate=False, creator=None):
    root = Path(root).absolute()
    checks = []

    def record(name, status, evidence):
        checks.append(dict(check=name, status=status, evidence=evidence))

    def run(name, operation):
        try:
            evidence = operation()
            record(name, "PASS", evidence or "Local check completed")
        except (ValueError, OSError, TypeError, KeyError) as exc:
            record(name, "FAIL", str(exc))

    # Refuse linked trees before reading or loading anything from the candidate.
    try:
        reject_links(root)
        if not root.is_dir():
            raise ValueError("Skill directory does not exist")
        for path in root.rglob("*"):
            reject_links(path)
    except (OSError, ValueError) as exc:
        record("local-tree", "FAIL", str(exc))
        return checks

    if not (root / "SKILL.md").is_file():
        record("manifest-file", "FAIL", "Required SKILL.md file is missing")
        return checks

    def links():
        count = 0
        for md in root.rglob("*.md"):
            # shortcut: packaged Markdown inline links only; manually review reference-style and code paths.
            for target in re.findall(r"\[[^\]\n]*\]\(([^)\n]+)\)", md.read_text(encoding="utf-8")):
                target = target.strip().strip("<>")
                parsed = urlsplit(target)
                if parsed.scheme in {"https", "http", "mailto"} or target.startswith("#"):
                    continue
                if parsed.scheme or parsed.netloc or "\\" in target:
                    raise ValueError(f"Unsafe local link in {md.name}: {target}")
                # All skill resource links are relative to the skill root per the contract.
                path = (root / unquote(parsed.path)).resolve()
                if not path.is_relative_to(root.resolve()) or not path.exists():
                    raise ValueError(f"Missing/escaping packaged link in {md.name}: {target}")
                count += 1
        return f"{count} packaged inline links exist within skill root; remote links not fetched"

    run("packaged-links", links)
    validator = creator_path(creator)
    if validator is None or not validator.is_file():
        record("creator-structure", "NOT TESTED", "No compatible creator CLI explicitly selected or script unavailable")
    elif validator.resolve().is_relative_to(root.resolve()):
        record("creator-structure", "FAIL", "Refusing to execute a validator from inside the candidate")
    else:
        try:
            result = subprocess.run(
                [sys.executable, "-X", "utf8", str(validator), str(root)],
                cwd=validator.parent, capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=30, check=False,
            )
            output = (result.stdout + result.stderr).strip()
            missing_module = result.returncode != 0 and "ModuleNotFoundError:" in result.stderr
            status = "NOT TESTED" if missing_module else ("PASS" if result.returncode == 0 else "FAIL")
            record("creator-structure", status, f"{validator}; exit={result.returncode}: {output}")
        except OSError as exc:
            record("creator-structure", "NOT TESTED", f"Validator could not start: {exc}")
        except subprocess.TimeoutExpired:
            record("creator-structure", "FAIL", f"{validator}: timed out after 30 seconds")

    def metadata():
        # Optional shared YAML parser; no hand-written partial YAML parser.
        import yaml
        content = (root / "SKILL.md").read_text(encoding="utf-8")
        match = re.match(r"\A---\r?\n(.*?)\r?\n---(?:\r?\n|$)", content, re.S)
        if not match:
            raise ValueError("Missing YAML frontmatter")
        try:
            data = yaml.safe_load(match[1])
        except yaml.YAMLError as exc:
            raise ValueError(str(exc)) from exc
        nonempty(data, ("name", "description"))
        skill_name(data["name"])
        if data["name"] != root.name or len(data["description"]) > 1024:
            raise ValueError("Name must match folder; description must be 1–1024 characters")
        return "Nonempty metadata; name equals directory"

    try:
        import yaml  # noqa: F401
    except ImportError:
        record("metadata", "NOT TESTED", "PyYAML unavailable; install only with authorization")
    else:
        run("metadata", metadata)
    if candidate:
        run("source-shape", lambda: check_source(json.loads((root / "source.json").read_text(encoding="utf-8"))))
        run("test-contract", lambda: "tests/cases.md exists" if (root / "tests/cases.md").is_file()
            else (_ for _ in ()).throw(ValueError("Missing tests/cases.md")))
        record("provenance-license-review", "NOT TESTED", "Verify remote SHA, file evidence and actual reuse rights")
    record("commands-and-task-behavior", "NOT TESTED", "Review and exercise safe commands/tasks separately")
    record("host-discovery-and-triggers", "NOT TESTED", "Requires discovery and invocation trials on each target host")
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("url").add_argument("repository")
    pre = sub.add_parser("preflight")
    pre.add_argument("--output", required=True)
    pre.add_argument("--name", required=True)
    val = sub.add_parser("validate")
    val.add_argument("skill")
    val.add_argument("--candidate", action="store_true")
    val.add_argument("--creator", help="Explicit reviewed creator directory with scripts/quick_validate.py CLI; no auto-discovery")
    args = parser.parse_args()
    try:
        if args.action == "url":
            result = {"repository": repository_url(args.repository), "access": "NOT TESTED"}
        elif args.action == "preflight":
            result = {"target": preflight(args.output, args.name), "write_access": "NOT TESTED"}
        else:
            result = validate(args.skill, args.candidate, args.creator)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return int(isinstance(result, list) and any(c["status"] == "FAIL" for c in result))
    except (ValueError, OSError) as exc:
        print(json.dumps({"status": "FAIL", "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
