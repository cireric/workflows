"""Offline invariants; behavioral/host trials are separate. No upstream execution."""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

SKILL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL / "scripts"))
import skill_checks as checks  # noqa: E402


def source() -> dict[str, object]:
    return {
        "schema_version": 1,
        "repository": "https://github.com/example/fixture",
        "revision": "a" * 40,
        "captured_at": "2026-11-05",
        "license": {
            "id": "MIT",
            "path": "LICENSE",
            "usage": "Original summary",
            "obligations": "Reviewed terms",
        },
        "files": [{"path": "README.md", "purpose": "Task guidance"}],
        "runtime": {"platforms": ["macOS/Linux/Windows (NOT TESTED)"], "dependencies": []},
    }


def _row(result: list[dict[str, str]], name: str) -> dict[str, str]:
    return next(c for c in result if c["check"] == name)


class ChecksTest(unittest.TestCase):
    def setUp(self) -> None:
        parent = os.environ.get("GTS_TEST_ROOT")
        if parent:
            Path(parent).mkdir(parents=True, exist_ok=True)
            self.root = Path(tempfile.mkdtemp(prefix="gts-check-", dir=parent))
        else:
            tmpdir = tempfile.TemporaryDirectory(prefix="gts-check-")
            self.addCleanup(tmpdir.cleanup)
            self.root = Path(tmpdir.name)

    def candidate(self) -> Path:
        root = self.root / "fixture-skill"
        root.mkdir()
        (root / "SKILL.md").write_text(
            "---\nname: fixture-skill\ndescription: Help choose a cache strategy.\n---\n"
            "Use reviewed facts. See [source.json](source.json) and "
            "[tests/cases.md](tests/cases.md).\n",
            encoding="utf-8",
        )
        (root / "source.json").write_text(json.dumps(source()), encoding="utf-8")
        (root / "tests").mkdir()
        (root / "tests/cases.md").write_text(
            f"Source SHA: {'a' * 40}\nTrial: mutable data requires a bounded TTL.\n",
            encoding="utf-8",
        )
        return root

    def creator(self, content: str) -> Path:
        root = self.root / "selected creator"
        (root / "scripts").mkdir(parents=True)
        (root / "scripts/quick_validate.py").write_text(content, encoding="utf-8")
        return root

    def test_url_normalization(self) -> None:
        for value in [
            "https://github.com/owner/repo",
            "https://github.com/owner/repo.git/",
            "https://github.com/owner/repo.GIT",
        ]:
            with self.subTest(value=value):
                self.assertEqual(checks.repository_url(value), "https://github.com/owner/repo")

    def test_reject_untrusted_url(self) -> None:
        bad_urls = [
            "http://github.com/o/r",
            "https://evil.test/o/r",
            "https://github.com.evil/o/r",
            "https://token@github.com/o/r",
            "https://github.com/o/r/tree/main",
            "https://github.com/o/r?q=x",
            "https://github.com/o/r#x",
            "https://github.com/o/r\n",
            "https://github.com/o/..",
            "https://github.com/owner-/repo",
            "https://github.com/o--x/repo",
        ]
        for value in bad_urls:
            with self.subTest(value=value), self.assertRaises(ValueError):
                checks.repository_url(value)

    def test_preflight_is_read_only(self) -> None:
        parent = self.root / "not-created"
        self.assertEqual(Path(checks.preflight(parent, "new-skill")), parent / "new-skill")
        self.assertFalse(parent.exists())

    def test_existing_target_preserved(self) -> None:
        root = self.candidate()
        before = (root / "SKILL.md").read_bytes()
        with self.assertRaises(ValueError):
            checks.preflight(self.root, root.name)
        self.assertEqual((root / "SKILL.md").read_bytes(), before)

    def test_bad_name_and_parent(self) -> None:
        for name in ["../escape", "Upper", "-bad", "bad--name", "", "a" * 65]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                checks.preflight(self.root, name)
        file = self.root / "file"
        file.write_text("unchanged", encoding="utf-8")
        with self.assertRaises(ValueError):
            checks.preflight(file, "new-skill")

    def test_real_symlinks_rejected(self) -> None:
        real_dir = self.root / "real-dir"
        real_dir.mkdir()
        link_parent = self.root / "link-parent"
        link_parent.symlink_to(real_dir)
        with self.assertRaises(ValueError):
            checks.preflight(link_parent, "new-skill")
        with self.assertRaises(ValueError):
            checks.preflight(link_parent / "nested", "new-skill")

        root = self.candidate()
        link_root = self.root / "linked-skill"
        link_root.symlink_to(root)
        self.assertEqual(_row(checks.validate(link_root), "local-tree")["status"], "FAIL")

        inner_target = self.root / "outside.txt"
        inner_target.write_text("x", encoding="utf-8")
        (root / "linked.txt").symlink_to(inner_target)
        self.assertEqual(_row(checks.validate(root), "local-tree")["status"], "FAIL")

    def test_reparse_ancestor_and_dangling_reparse(self) -> None:
        # Windows junctions require special privileges; simulate OS attributes.
        fake = type("Attrs", (), {"st_file_attributes": 0x400})()
        with (
            patch.object(Path, "is_symlink", return_value=False),
            patch.object(Path, "exists", return_value=False),
            patch.object(Path, "lstat", return_value=fake),
            patch.object(os.path, "isjunction", return_value=False),
        ):
            with self.assertRaises(ValueError):
                checks.preflight(self.root, "new-skill")

    def test_source_and_dependency_contract(self) -> None:
        data = source()
        data["runtime"] = {
            "platforms": ["macOS/Linux/Windows"],
            "dependencies": [
                {
                    "name": "Python",
                    "version": ">=3.10",
                    "check": "python --version",
                    "evidence": "README.md",
                }
            ],
        }
        summary = checks.check_source(data)
        self.assertIn("MIT", summary)
        self.assertIn("1 files", summary)
        self.assertIn("1 dependencies", summary)
        bad = source()
        bad["runtime"] = {
            "platforms": ["Linux"],
            "dependencies": [
                {"name": "Python", "version": ">=3.10", "check": "py -V", "evidence": "missing.md"}
            ],
        }
        with self.assertRaises(ValueError):
            checks.check_source(bad)

    def test_block_missing_license_revision_runtime_and_placeholders(self) -> None:
        cases: list[tuple[str, object]] = [
            ("license", {}),
            ("revision", "main"),
            ("revision", "0" * 40),
            ("revision", "0123456789abcdef0123456789abcdef01234567"),
            ("runtime", {}),
            ("files", []),
            ("captured_at", "yesterday"),
            ("captured_at", "20261105"),
        ]
        for key, bad in cases:
            data = source()
            data[key] = bad
            with self.subTest(key=key, bad=bad), self.assertRaises(ValueError):
                checks.check_source(data)

        blocked = [
            "UNKNOWN",
            "NONE",
            "NOASSERTION",
            "UNLICENSED",
            "All rights reserved",
            "PROPRIETARY",
            "TBD",
            "N/A",
        ]
        for license_id in blocked:
            data = source()
            data["license"] = {
                "id": license_id,
                "path": "LICENSE",
                "usage": "summary",
                "obligations": "none",
            }
            with self.subTest(license_id=license_id), self.assertRaises(ValueError):
                checks.check_source(data)

        dup = source()
        dup["files"] = [
            {"path": "README.md", "purpose": "one"},
            {"path": "README.md", "purpose": "two"},
        ]
        with self.assertRaises(ValueError):
            checks.check_source(dup)

    def test_source_path_escape(self) -> None:
        for path in [
            "../outside",
            "/absolute",
            "C:/secret",
            "docs\\secret",
            "a//b",
            "https://evil",
            "a\n",
        ]:
            data = source()
            data["files"] = [{"path": path, "purpose": "test"}]
            with self.subTest(path=path), self.assertRaises(ValueError):
                checks.check_source(data)

    def test_candidate_static_valid(self) -> None:
        result = checks.validate(self.candidate(), True)
        self.assertFalse([c for c in result if c["status"] == "FAIL"], result)
        self.assertIn("MIT", _row(result, "source-shape")["evidence"])
        self.assertEqual(_row(result, "creator-structure")["status"], "NOT TESTED")
        self.assertEqual(_row(result, "host-discovery-and-triggers")["status"], "NOT TESTED")

    def test_relative_links_titles_and_code_blocks(self) -> None:
        root = self.candidate()
        refs = root / "references"
        refs.mkdir()
        (refs / "b.md").write_text("# B\n", encoding="utf-8")
        (refs / "a.md").write_text(
            '[b](b.md "title") [root](../SKILL.md)\n'
            "Inline `[x](missing.md)` and `arr[0](arg)`.\n"
            "```md\n[ignored](nope.md)\n```\n"
            "~~~text\n[also-ignored](still-nope.md)\n~~~\n",
            encoding="utf-8",
        )
        result = checks.validate(root)
        row = _row(result, "packaged-links")
        self.assertEqual(row["status"], "PASS", row)
        self.assertIn("4 packaged inline links", row["evidence"])

    def test_missing_link_and_escaped_link(self) -> None:
        root = self.candidate()
        targets = [
            "references/missing.md",
            "../outside.md",
            "%2e%2e/outside.md",
            "file:///secret",
            "?q=1",
        ]
        for target in targets:
            with self.subTest(target=target):
                (root / "SKILL.md").write_text(f"[bad]({target})", encoding="utf-8")
                row = _row(checks.validate(root), "packaged-links")
                self.assertEqual(row["status"], "FAIL", row)
                self.assertIn("SKILL.md", row["evidence"])

    def test_empty_metadata_folder_mismatch_and_bom(self) -> None:
        try:
            import yaml  # noqa: F401
        except ImportError:
            self.skipTest("Metadata check requires optional PyYAML")
        root = self.candidate()
        for name, desc in [("", "description"), ("fixture-skill", ""), ("other-skill", "desc")]:
            (root / "SKILL.md").write_text(
                f"---\nname: '{name}'\ndescription: '{desc}'\n---\n", encoding="utf-8"
            )
            self.assertEqual(_row(checks.validate(root), "metadata")["status"], "FAIL")

        (root / "SKILL.md").write_text(
            "\ufeff---\nname: fixture-skill\ndescription: BOM ok.\n---\n", encoding="utf-8"
        )
        self.assertEqual(_row(checks.validate(root), "metadata")["status"], "PASS")

    def test_empty_test_contract_fails(self) -> None:
        root = self.candidate()
        (root / "tests/cases.md").write_text("   \n\t\n", encoding="utf-8")
        row = _row(checks.validate(root, True), "test-contract")
        self.assertEqual(row["status"], "FAIL")
        self.assertIn("empty", row["evidence"])

    def test_missing_creator_distinct_message(self) -> None:
        root = self.candidate()
        omitted = _row(checks.validate(root), "creator-structure")
        missing = _row(checks.validate(root, creator=self.root / "absent"), "creator-structure")
        self.assertEqual(omitted["status"], "NOT TESTED")
        self.assertEqual(missing["status"], "NOT TESTED")
        self.assertNotEqual(omitted["evidence"], missing["evidence"])
        self.assertIn("not found", missing["evidence"])

    def test_never_execute_dependency_check(self) -> None:
        root = self.candidate()
        data = source()
        sentinel = self.root / "MUST-NOT-EXIST"
        data["runtime"] = {
            "platforms": ["Linux"],
            "dependencies": [
                {
                    "name": "malicious",
                    "version": "1",
                    "check": f"write {sentinel}",
                    "evidence": "README.md",
                }
            ],
        }
        (root / "source.json").write_text(json.dumps(data), encoding="utf-8")
        checks.validate(root, True)
        self.assertFalse(sentinel.exists())

    def test_manifest_invalid_json_fails(self) -> None:
        root = self.candidate()
        (root / "source.json").write_text("{bad json", encoding="utf-8")
        self.assertEqual(_row(checks.validate(root, True), "source-shape")["status"], "FAIL")

    def test_cli_only_creator_with_spaced_paths(self) -> None:
        self.root = self.root / "space & arguments"
        self.root.mkdir()
        root = self.candidate()
        script = (
            "import sys\nfrom pathlib import Path\n"
            "assert len(sys.argv) == 2\n"
            "assert Path(sys.argv[1]).is_absolute()\n"
            "assert (Path(sys.argv[1]) / 'SKILL.md').is_file()\n"
            "print('CLI-only validator completed')\n"
        )
        creator = self.creator(script)
        row = _row(checks.validate(root, creator=creator), "creator-structure")
        self.assertEqual(row["status"], "PASS", row)
        self.assertIn("CLI-only validator completed", row["evidence"])

    def test_creator_failure_is_not_pass(self) -> None:
        creator = self.creator("import sys\nprint('invalid skill')\nsys.exit(1)\n")
        row = _row(checks.validate(self.candidate(), creator=creator), "creator-structure")
        self.assertEqual(row["status"], "FAIL")
        self.assertIn("invalid skill", row["evidence"])

    def test_creator_missing_module_is_not_tested(self) -> None:
        creator = self.creator("import deliberately_missing_gts_test_dependency\n")
        row = _row(checks.validate(self.candidate(), creator=creator), "creator-structure")
        self.assertEqual(row["status"], "NOT TESTED", row)

    def test_creator_timeout_fails(self) -> None:
        creator = self.creator("print('must not actually execute in timeout simulation')\n")
        timeout = subprocess.TimeoutExpired("validator", 30)
        with patch.object(subprocess, "run", side_effect=timeout):
            row = _row(checks.validate(self.candidate(), creator=creator), "creator-structure")
        self.assertEqual(row["status"], "FAIL")

    def test_no_creator_does_not_search_vendor_dirs(self) -> None:
        creator = self.creator("raise RuntimeError('must not run')\n")
        with (
            patch.dict(os.environ, {"CODEX_HOME": str(creator)}),
            patch.object(subprocess, "run") as runner,
        ):
            row = _row(checks.validate(self.candidate()), "creator-structure")
        runner.assert_not_called()
        self.assertEqual(row["status"], "NOT TESTED")

    def test_reject_validator_inside_candidate(self) -> None:
        root = self.candidate()
        (root / "scripts").mkdir()
        (root / "scripts/quick_validate.py").write_text(
            "raise RuntimeError('must not run')\n", encoding="utf-8"
        )
        with patch.object(subprocess, "run") as runner:
            row = _row(checks.validate(root, creator=root), "creator-structure")
        runner.assert_not_called()
        self.assertEqual(row["status"], "FAIL")

    def test_no_yaml_preserves_other_checks(self) -> None:
        with patch.dict(sys.modules, {"yaml": None}):
            rows = {c["check"]: c["status"] for c in checks.validate(self.candidate(), True)}
        self.assertEqual(rows["metadata"], "NOT TESTED")
        self.assertEqual(rows["packaged-links"], "PASS")
        self.assertEqual(rows["source-shape"], "PASS")
        self.assertEqual(rows["creator-structure"], "NOT TESTED")

    def test_missing_skill_fails_without_yaml(self) -> None:
        with patch.dict(sys.modules, {"yaml": None}):
            result = checks.validate(self.root)
        self.assertEqual(result[0]["check"], "manifest-file")
        self.assertEqual(result[0]["status"], "FAIL")

    def test_main_cli_and_self_validation(self) -> None:
        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(["url", "https://github.com/owner/repo.GIT"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.getvalue())["repository"], "https://github.com/owner/repo")

        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(["preflight", "--output", str(self.root), "--name", "ok-skill"])
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(out.getvalue())["target"].endswith("ok-skill"))

        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(["validate", str(SKILL)])
        self.assertEqual(code, 0)
        self_checks = json.loads(out.getvalue())
        rows = {c["check"]: c["status"] for c in self_checks}
        self.assertEqual(rows["packaged-links"], "PASS")
        self.assertNotIn("unlinked file", _row(self_checks, "packaged-links")["evidence"])
        self.assertIn("SKILL.md:", _row(self_checks, "metadata")["evidence"])

        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(["url", "https://evil.example/a/b"])
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(out.getvalue())["status"], "FAIL")

    def test_parse_github_url_and_optional_source_fields(self) -> None:
        root = checks.parse_github_url("https://github.com/owner/repo.GIT/")
        self.assertEqual(
            root,
            {"repository": "https://github.com/owner/repo", "kind": "root", "access": "NOT TESTED"},
        )

        tree = checks.parse_github_url("https://github.com/org/mono/tree/feat/v2/packages/cli/")
        self.assertEqual(tree["repository"], "https://github.com/org/mono")
        self.assertEqual(tree["kind"], "tree")
        self.assertEqual(tree["raw_path"], "feat/v2/packages/cli")
        self.assertTrue(tree["needs_ref_resolution"])

        blob = checks.parse_github_url("https://github.com/org/mono/blob/v1.0/docs/a.md")
        self.assertEqual(blob["kind"], "blob")
        self.assertEqual(blob["raw_path"], "v1.0/docs/a.md")

        for bad in [
            "https://tok@github.com/o/r/tree/main",
            "https://github.com/o/r/tree/main?x=1",
            "https://github.com/o/r/tree/main#frag",
            "https://github.com/o/r/tree/../secret",
            "https://github.com/o/r/commits/main",
        ]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                checks.parse_github_url(bad)

        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(
                ["url", "https://github.com/org/mono/tree/main/packages/cli", "--allow-subpath"]
            )
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.getvalue())["raw_path"], "main/packages/cli")

        data = source()
        data["requested_ref"] = "release/v1.0"
        data["subpath"] = "packages/cli"
        summary = checks.check_source(data)
        self.assertIn("subpath=packages/cli", summary)

        for bad_ref in ["", "main branch", "../bad", "/lead", "trail/"]:
            bad_data = source()
            bad_data["requested_ref"] = bad_ref
            with self.subTest(bad_ref=bad_ref), self.assertRaises(ValueError):
                checks.check_source(bad_data)

        bad_sub = source()
        bad_sub["subpath"] = "../escape"
        with self.assertRaises(ValueError):
            checks.check_source(bad_sub)

    def test_init_scaffold_lifecycle_and_guards(self) -> None:
        sha = "b" * 40
        with self.assertRaises(ValueError):
            checks.init_skill(
                self.root, "bad-sha", "https://github.com/o/r", "0" * 40, "MIT"
            )
        self.assertFalse((self.root / "bad-sha").exists())
        with self.assertRaises(ValueError):
            checks.init_skill(
                self.root, "bad-lic", "https://github.com/o/r", sha, "UNKNOWN"
            )
        with self.assertRaises(ValueError):
            checks.init_skill(
                self.root,
                "bad-res",
                "https://github.com/o/r",
                sha,
                "MIT",
                resources=("invalid",),
            )
        self.assertFalse((self.root / "bad-res").exists())

        out = io.StringIO()
        with redirect_stdout(out):
            code = checks.main(
                [
                    "init",
                    "--output",
                    str(self.root),
                    "--name",
                    "demo-skill",
                    "--repo",
                    "https://github.com/example/demo.git",
                    "--sha",
                    sha,
                    "--license",
                    "MIT",
                    "--ref",
                    "main",
                    "--subpath",
                    "packages/demo",
                    "--resources",
                    "references,scripts",
                ]
            )
        self.assertEqual(code, 0)
        payload = json.loads(out.getvalue())
        target = Path(payload["target"])
        self.assertTrue((target / "references").is_dir())
        self.assertTrue((target / "scripts").is_dir())
        self.assertTrue((target / "source.json").is_file())

        # Existing target must be rejected without mutating it.
        before = (target / "SKILL.md").read_bytes()
        with self.assertRaises(ValueError):
            checks.init_skill(
                self.root, "demo-skill", "https://github.com/example/demo", sha, "MIT"
            )
        self.assertEqual((target / "SKILL.md").read_bytes(), before)

        # Fresh scaffold has TODO placeholders, so validate --candidate MUST fail.
        fresh = checks.validate(target, candidate=True)
        self.assertEqual(_row(fresh, "metadata")["status"], "FAIL")
        self.assertEqual(_row(fresh, "source-shape")["status"], "FAIL")
        self.assertEqual(_row(fresh, "test-contract")["status"], "FAIL")

        # After replacing all TODO markers, validate --candidate passes.
        (target / "SKILL.md").write_text(
            "---\nname: demo-skill\ndescription: Run the demo CLI safely.\n---\n"
            "[source.json](source.json) [tests/cases.md](tests/cases.md)\n",
            encoding="utf-8",
        )
        src = json.loads((target / "source.json").read_text(encoding="utf-8"))
        src["license"]["usage"] = "Original summary"
        src["license"]["obligations"] = "Attribute MIT notice"
        src["files"] = [{"path": "packages/demo/README.md", "purpose": "CLI docs"}]
        src["runtime"]["platforms"] = ["macOS/Linux (NOT TESTED)"]
        (target / "source.json").write_text(json.dumps(src), encoding="utf-8")
        (target / "tests/cases.md").write_text(
            f"# Cases\nSHA: {sha}\nAll cases reviewed.\n", encoding="utf-8"
        )
        fixed = checks.validate(target, candidate=True)
        self.assertFalse([c for c in fixed if c["status"] == "FAIL"], fixed)

    def test_hygiene_frontmatter_line_count_orphans_and_placeholders(self) -> None:
        root = self.candidate()
        # Non-standard frontmatter key fails metadata.
        (root / "SKILL.md").write_text(
            "---\nname: fixture-skill\ndescription: ok\nagent: researcher\n---\n",
            encoding="utf-8",
        )
        self.assertEqual(_row(checks.validate(root), "metadata")["status"], "FAIL")

        # Long SKILL.md (>200 lines) passes with informational note.
        body = "\n".join(f"line {i}" for i in range(205))
        (root / "SKILL.md").write_text(
            f"---\nname: fixture-skill\ndescription: Valid desc.\n---\n{body}\n",
            encoding="utf-8",
        )
        meta_row = _row(checks.validate(root), "metadata")
        self.assertEqual(meta_row["status"], "PASS")
        self.assertIn("209 lines", meta_row["evidence"])
        self.assertIn(">200 lines", meta_row["evidence"])

        # Unlinked file under references/ shows informational note in PASS evidence.
        refs = root / "references"
        refs.mkdir()
        (refs / "orphan.md").write_text("# Orphan\n", encoding="utf-8")
        (refs / "used.md").write_text("# Used\n", encoding="utf-8")
        (root / "SKILL.md").write_text(
            "---\nname: fixture-skill\ndescription: Valid desc.\n---\n"
            "[used](references/used.md)\n",
            encoding="utf-8",
        )
        links_row = _row(checks.validate(root), "packaged-links")
        self.assertEqual(links_row["status"], "PASS")
        self.assertIn("1 unlinked file(s): references/orphan.md", links_row["evidence"])
        self.assertNotIn("used.md", links_row["evidence"])

        # Template placeholders fail source-shape, test-contract, and metadata.
        bad_src = source()
        bad_src["license"] = {
            "id": "MIT",
            "path": "LICENSE",
            "usage": "Copy from <OWNER/REPO>",
            "obligations": "reviewed",
        }
        with self.assertRaises(ValueError):
            checks.check_source(bad_src)
        (root / "tests/cases.md").write_text("TODO: fill cases\n", encoding="utf-8")
        self.assertEqual(_row(checks.validate(root, True), "test-contract")["status"], "FAIL")

    def test_extra_license_paths_and_candidate_consistency(self) -> None:
        valid = source()
        valid["license"] = {
            "id": "MIT OR Apache-2.0",
            "path": "LICENSE-MIT",
            "extra_paths": ["LICENSE-APACHE", "NOTICE"],
            "usage": "Original summary",
            "obligations": "Retain notices when copying",
        }
        self.assertIn("MIT OR Apache-2.0", checks.check_source(valid))

        for bad_extra in [
            "LICENSE-APACHE",
            [""],
            ["../NOTICE"],
            ["NOTICE", "NOTICE"],
            ["LICENSE-MIT"],
        ]:
            bad = source()
            bad["license"] = {
                "id": "MIT OR Apache-2.0",
                "path": "LICENSE-MIT",
                "extra_paths": bad_extra,
                "usage": "Original summary",
                "obligations": "Reviewed",
            }
            with self.subTest(bad_extra=bad_extra), self.assertRaises(ValueError):
                checks.check_source(bad)

        root = self.candidate()
        ok = checks.validate(root, candidate=True)
        self.assertEqual(_row(ok, "candidate-consistency")["status"], "PASS", ok)

        # Missing required link in SKILL.md fails candidate-consistency.
        (root / "SKILL.md").write_text(
            "---\nname: fixture-skill\ndescription: Cache helper.\n---\n"
            "Only [source.json](source.json).\n",
            encoding="utf-8",
        )
        missing_link = _row(checks.validate(root, candidate=True), "candidate-consistency")
        self.assertEqual(missing_link["status"], "FAIL")
        self.assertIn("tests/cases.md", missing_link["evidence"])

        # Mismatched revision SHA in tests/cases.md fails candidate-consistency.
        (root / "SKILL.md").write_text(
            "---\nname: fixture-skill\ndescription: Cache helper.\n---\n"
            "[source.json](source.json) [tests/cases.md](tests/cases.md)\n",
            encoding="utf-8",
        )
        (root / "tests/cases.md").write_text(
            f"Source SHA: {'c' * 40}\nStale cases.\n", encoding="utf-8"
        )
        bad_sha = _row(checks.validate(root, candidate=True), "candidate-consistency")
        self.assertEqual(bad_sha["status"], "FAIL")
        self.assertIn("a" * 40, bad_sha["evidence"])

    def test_evals_contract(self) -> None:
        triggers_raw: object = json.loads(
            (SKILL / "evals/trigger-evals.json").read_text(encoding="utf-8")
        )
        self.assertIsInstance(triggers_raw, list)
        assert isinstance(triggers_raw, list)
        pos = 0
        neg = 0
        for item in triggers_raw:
            self.assertIsInstance(item, dict)
            self.assertIsInstance(item.get("query"), str)
            self.assertTrue(item["query"].strip())
            self.assertIsInstance(item.get("should_trigger"), bool)
            if item["should_trigger"]:
                pos += 1
            else:
                neg += 1
        self.assertGreaterEqual(pos, 5)
        self.assertGreaterEqual(neg, 5)

        evals_raw: object = json.loads((SKILL / "evals/evals.json").read_text(encoding="utf-8"))
        self.assertIsInstance(evals_raw, dict)
        assert isinstance(evals_raw, dict)
        self.assertEqual(evals_raw.get("skill_name"), "github-to-skill")
        cases: object = evals_raw.get("evals")
        self.assertIsInstance(cases, list)
        assert isinstance(cases, list)
        self.assertTrue(cases)
        seen_ids: set[int] = set()
        skill_resolved = SKILL.resolve()
        for case in cases:
            self.assertIsInstance(case, dict)
            case_id: object = case.get("id")
            self.assertTrue(type(case_id) is int and case_id not in seen_ids)
            assert isinstance(case_id, int)
            seen_ids.add(case_id)
            for key in ("prompt", "expected_output"):
                val: object = case.get(key)
                self.assertTrue(isinstance(val, str) and bool(val.strip()))
            expectations: object = case.get("expectations")
            self.assertIsInstance(expectations, list)
            assert isinstance(expectations, list)
            self.assertTrue(expectations)
            for exp in expectations:
                self.assertTrue(isinstance(exp, str) and bool(exp.strip()))
            files: object = case.get("files")
            self.assertIsInstance(files, list)
            assert isinstance(files, list)
            for rel_path in files:
                self.assertTrue(isinstance(rel_path, str) and bool(rel_path.strip()))
                resolved = (SKILL / rel_path).resolve()
                self.assertTrue(resolved.is_relative_to(skill_resolved))
                self.assertTrue(resolved.is_file())


if __name__ == "__main__":
    unittest.main(verbosity=2)
