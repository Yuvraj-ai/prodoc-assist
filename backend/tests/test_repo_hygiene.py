from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def test_secret_hygiene_pydantic_invariant_and_submission_artifacts() -> None:
    # 1. .env must be ignored and absent from git index
    tracked = subprocess.check_output(
        ["git", "ls-files"], cwd=ROOT, text=True
    ).splitlines()
    assert ".env" not in tracked

    ignore_rc = subprocess.run(
        ["git", "check-ignore", "-q", ".env"], cwd=ROOT
    ).returncode
    assert ignore_rc == 0

    # 2. .env.example exists with variable names only (no secret values)
    env_example = (ROOT / ".env.example").read_text(encoding="utf-8")
    for line in env_example.splitlines():
        s = line.strip()
        if s and not s.startswith("#") and "=" in s:
            key, val = s.split("=", 1)
            assert val.strip() == "", f".env.example key {key} must have empty value!"

    # 3. No @dataclass in backend/ (100% Pydantic BaseModel invariant)
    for py_file in (ROOT / "backend" / "app").rglob("*.py"):
        src = py_file.read_text(encoding="utf-8")
        assert "@dataclass" not in src, f"@dataclass found in {py_file}"

    # 4. No hardcoded DB credentials in tracked code
    cred_re = re.compile(r"postgresql(?:\+psycopg)?://[^/\s]+:[^@\s]+@ep-[a-z0-9\-]+\.")
    for rel in tracked:
        if rel.endswith((".png", ".webp", ".pdf", ".lock")):
            continue
        p = ROOT / rel
        if p.is_file():
            txt = p.read_text(encoding="utf-8", errors="ignore")
            if "test_phase0_smoke.py" not in rel:
                assert not cred_re.search(txt), f"Potential credential URL in {rel}"

    # 5. Required submission files & configs exist and parse cleanly
    required_files = [
        "LICENSE",
        "COMMERCIAL-LICENSE.md",
        "README.md",
        "docs/ARCHITECTURE.md",
        "docs/LIMITATIONS.md",
        "docker-compose.yml",
        "backend/Dockerfile",
        "frontend/Dockerfile",
        "frontend/nginx.conf",
        "vercel.json",
        "evals/RESULTS.md",
    ]
    for rf in required_files:
        assert (ROOT / rf).is_file(), f"Missing required submission artifact: {rf}"

    vercel_cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    assert "rewrites" in vercel_cfg
    compose_cfg = yaml.safe_load(
        (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    )
    assert {"db", "backend", "frontend"} <= set(compose_cfg["services"].keys())
