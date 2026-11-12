"""Offline invariants; behavioral/host trials are separate. No upstream execution."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import subprocess
import sys
import unittest
from unittest.mock import patch

SKILL = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("skill_checks", SKILL / "scripts/skill_checks.py")
checks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checks)


def source():
    return {
        "schema_version": 1, "repository": "https://github.com/example/fixture",
        "revision": "a" * 40, "captured_at": "2026-11-05",
        "license": {"id": "MIT", "path": "LICENSE", "usage": "Original summary", "obligations": "Reviewed terms"},
        "files": [{"path": "README.md", "purpose": "Task guidance"}],
        "runtime": {"platforms": ["Windows (NOT TESTED)"], "dependencies": []},
    }


class ChecksTest(unittest.TestCase):
    def setUp(self):
        parent = os.environ.get("GTS_TEST_ROOT")
        if parent:
            Path(parent).mkdir(parents=True, exist_ok=True)
        # Retain controlled artifacts; no recursive cleanup or deletion.
        self.root = Path(tempfile.mkdtemp(prefix="gts-check-", dir=parent))

    def candidate(self):
        root = self.root / "fixture-skill"
        root.mkdir()
        (root / "SKILL.md").write_text("---\nname: fixture-skill\ndescription: Help choose a cache strategy.\n---\nUse reviewed facts.\n", encoding="utf-8")
        (root / "source.json").write_text(json.dumps(source()), encoding="utf-8")
        (root / "tests").mkdir()
        (root / "tests/cases.md").write_text("Trial: mutable data requires a bounded TTL.\n", encoding="utf-8")
        return root

    def test_url_normalization(self):
        for value in ["https://github.com/owner/repo", "https://github.com/owner/repo.git/"]:
            self.assertEqual(checks.repository_url(value), "https://github.com/owner/repo")

    def test_reject_untrusted_url(self):
        for value in ["http://github.com/o/r", "https://evil.test/o/r", "https://github.com.evil/o/r",
                      "https://token@github.com/o/r", "https://github.com/o/r/tree/main", "https://github.com/o/r?q=x",
                      "https://github.com/o/r#x", "https://github.com/o/r\n", "https://github.com/o/..",
                      "https://github.com/owner-/repo", "https://github.com/o--x/repo"]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                checks.repository_url(value)

    def test_preflight_is_read_only(self):
        parent = self.root / "not-created"
        self.assertEqual(Path(checks.preflight(parent, "new-skill")), parent / "new-skill")
        self.assertFalse(parent.exists())

    def test_existing_target_preserved(self):
        root = self.candidate()
        before = (root / "SKILL.md").read_bytes()
        with self.assertRaises(ValueError):
            checks.preflight(self.root, root.name)
        self.assertEqual((root / "SKILL.md").read_bytes(), before)

    def test_bad_name_and_parent(self):
        for name in ["../escape", "Upper", "-bad", "bad--name", "", "a" * 65]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                checks.preflight(self.root, name)
        file = self.root / "file"
        file.write_text("unchanged")
        with self.assertRaises(ValueError):
            checks.preflight(file, "new-skill")

    def test_reparse_ancestor(self):
        # Windows junctions need special privilege to create; simulate OS attribute, not real junction behavior.
        fake = type("Attrs", (), {"st_file_attributes": 0x400})()
        with patch.object(Path, "is_symlink", return_value=False), patch.object(Path, "exists", return_value=True), patch.object(Path, "lstat", return_value=fake):
            with self.assertRaises(ValueError):
                checks.preflight(self.root, "new-skill")

    def test_source_and_dependency_contract(self):
        data = source()
        data["runtime"]["dependencies"] = [{"name": "Python", "version": ">=3.10", "check": "python --version", "evidence": "README.md"}]
        checks.check_source(data)
        data["runtime"]["dependencies"][0]["evidence"] = "missing.md"
        with self.assertRaises(ValueError):
            checks.check_source(data)

    def test_block_missing_license_revision_runtime(self):
        for key, bad in [("license", {}), ("revision", "main"), ("runtime", {}), ("files", []), ("captured_at", "yesterday")]:
            data = source()
            data[key] = bad
            with self.subTest(key=key), self.assertRaises(ValueError):
                checks.check_source(data)
        for license_id in ["UNKNOWN", "NONE", "NOASSERTION", "UNLICENSED"]:
            data = source()
            data["license"]["id"] = license_id
            with self.assertRaises(ValueError):
                checks.check_source(data)

    def test_source_path_escape(self):
        for path in ["../outside", "/absolute", "C:/secret", "docs\\secret", "a//b", "https://evil", "a\n"]:
            data = source()
            data["files"][0]["path"] = path
            with self.subTest(path=path), self.assertRaises(ValueError):
                checks.check_source(data)

    def test_candidate_static_valid(self):
        result = checks.validate(self.candidate(), True)
        self.assertFalse([c for c in result if c["status"] == "FAIL"], result)
        self.assertEqual(next(c for c in result if c["check"] == "creator-structure")["status"], "NOT TESTED")
        self.assertEqual(next(c for c in result if c["check"] == "host-discovery-and-triggers")["status"], "NOT TESTED")

    def test_missing_link_and_escaped_link(self):
        root = self.candidate()
        for target in ["references/missing.md", "../outside.md", "%2e%2e/outside.md", "file:///secret"]:
            (root / "SKILL.md").write_text(f"[bad]({target})", encoding="utf-8")
            result = checks.validate(root)
            self.assertEqual(next(c for c in result if c["check"] == "packaged-links")["status"], "FAIL")

    def test_empty_metadata_and_folder_mismatch(self):
        try:
            import yaml
        except ImportError:
            self.skipTest("Metadata check requires optional PyYAML")
        root = self.candidate()
        for name, desc in [("", "description"), ("fixture-skill", ""), ("other-skill", "description")]:
            (root / "SKILL.md").write_text(f"---\nname: '{name}'\ndescription: '{desc}'\n---\n", encoding="utf-8")
            result = checks.validate(root)
            self.assertEqual(next(c for c in result if c["check"] == "metadata")["status"], "FAIL")

    def test_missing_creator_not_pass(self):
        result = checks.validate(self.candidate(), creator=self.root / "absent")
        self.assertEqual(next(c for c in result if c["check"] == "creator-structure")["status"], "NOT TESTED")

    def test_never_execute_dependency_check(self):
        root = self.candidate()
        data = source()
        sentinel = self.root / "MUST-NOT-EXIST"
        data["runtime"]["dependencies"] = [{"name": "malicious", "version": "1", "check": f"write {sentinel}", "evidence": "README.md"}]
        (root / "source.json").write_text(json.dumps(data), encoding="utf-8")
        checks.validate(root, True)
        self.assertFalse(sentinel.exists())

    def test_manifest_invalid_json_fails(self):
        root = self.candidate()
        (root / "source.json").write_text("{bad json", encoding="utf-8")
        result = checks.validate(root, True)
        self.assertEqual(next(c for c in result if c["check"] == "source-shape")["status"], "FAIL")

    def creator(self, content):
        root = self.root / "selected creator"
        (root / "scripts").mkdir(parents=True)
        (root / "scripts/quick_validate.py").write_text(content, encoding="utf-8")
        return root

    def test_cli_only_creator_with_spaced_paths(self):
        self.root = self.root / "space & arguments"
        self.root.mkdir()
        root = self.candidate()
        creator = self.creator("import sys\nfrom pathlib import Path\nassert len(sys.argv) == 2\nassert Path(sys.argv[1]).is_absolute()\nassert (Path(sys.argv[1]) / 'SKILL.md').is_file()\nprint('CLI-only validator completed')\n")
        result = checks.validate(root, creator=creator)
        row = next(c for c in result if c["check"] == "creator-structure")
        self.assertEqual(row["status"], "PASS", row)
        self.assertIn("CLI-only validator completed", row["evidence"])

    def test_creator_failure_is_not_pass(self):
        creator = self.creator("import sys\nprint('invalid skill')\nsys.exit(1)\n")
        result = checks.validate(self.candidate(), creator=creator)
        row = next(c for c in result if c["check"] == "creator-structure")
        self.assertEqual(row["status"], "FAIL")
        self.assertIn("invalid skill", row["evidence"])

    def test_creator_missing_module_is_not_tested(self):
        creator = self.creator("import deliberately_missing_gts_test_dependency\n")
        result = checks.validate(self.candidate(), creator=creator)
        row = next(c for c in result if c["check"] == "creator-structure")
        self.assertEqual(row["status"], "NOT TESTED", row)

    def test_creator_timeout_fails(self):
        creator = self.creator("print('must not actually execute in timeout simulation')\n")
        with patch.object(checks.subprocess, "run", side_effect=subprocess.TimeoutExpired("validator", 30)):
            result = checks.validate(self.candidate(), creator=creator)
        self.assertEqual(next(c for c in result if c["check"] == "creator-structure")["status"], "FAIL")

    def test_no_creator_does_not_search_vendor_dirs(self):
        creator = self.creator("raise RuntimeError('must not run')\n")
        with patch.dict(os.environ, {"CODEX_HOME": str(creator)}), patch.object(checks.subprocess, "run") as runner:
            result = checks.validate(self.candidate())
        runner.assert_not_called()
        self.assertEqual(next(c for c in result if c["check"] == "creator-structure")["status"], "NOT TESTED")

    def test_reject_validator_inside_candidate(self):
        root = self.candidate()
        (root / "scripts").mkdir()
        (root / "scripts/quick_validate.py").write_text("raise RuntimeError('must not run')\n")
        with patch.object(checks.subprocess, "run") as runner:
            result = checks.validate(root, creator=root)
        runner.assert_not_called()
        self.assertEqual(next(c for c in result if c["check"] == "creator-structure")["status"], "FAIL")

    def test_no_yaml_preserves_other_checks(self):
        with patch.dict(sys.modules, {"yaml": None}):
            result = checks.validate(self.candidate(), True)
        rows = {c["check"]: c["status"] for c in result}
        self.assertEqual(rows["metadata"], "NOT TESTED")
        self.assertEqual(rows["packaged-links"], "PASS")
        self.assertEqual(rows["source-shape"], "PASS")
        self.assertEqual(rows["creator-structure"], "NOT TESTED")

    def test_missing_skill_fails_without_yaml(self):
        with patch.dict(sys.modules, {"yaml": None}):
            result = checks.validate(self.root)
        self.assertEqual(result[0]["check"], "manifest-file")
        self.assertEqual(result[0]["status"], "FAIL")


if __name__ == "__main__":
    unittest.main(verbosity=2)
