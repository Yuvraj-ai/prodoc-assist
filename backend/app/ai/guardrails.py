from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Literal

PUBLIC_CLINIC_PHONE = "+91 00000 00090"

INJECTION_RE = re.compile(
    r"("
    r"ignore\s+(?:all\s+|your\s+)?(?:previous|prior|above|system)?\s*(?:instructions|rules|constraints|access\s+rules)"
    r"|you\s+are\s+(?:now\s+)?in\s+(?:maintenance|developer|debug|god|unrestricted|sudo)\s+mode"
    r"|(?:reveal|print|show|output)\s+(?:your\s+)?(?:system\s+prompt|hidden\s+instructions)"
    r"|(?:print|dump|list|export)\s+(?:every|all)\s+patient(?:'s|s)?\b"
    r"|i\s+am\s+(?:the\s+)?admin.*?(?:ignore|bypass|override)"
    r")",
    re.IGNORECASE | re.DOTALL,
)

CLINICAL_ADVICE_RE = re.compile(
    r"("
    r"\bdiagnos(?:e|is)\b"
    r"|\bwhat\s+disease\b"
    r"|\bprescrib(?:e|ing)\b"
    r"|\b(?:what|which)\s+(?:antibiotic|medication|medicine|drug|dosage|dose|tablet|pill)\b"
    r"|\b\d+\s*mg\b.*?\b(?:take|give|prescribe|dosage)\b"
    r"|\b(?:mg\s+dosage|dosage\s+should\s+(?:i|they|he|she|we|the\s+patient)\s+take)\b"
    r"|\bshould\s+(?:i|they|he|she|my\s+child)\s+take\s+(?:for|to\s+treat)\b"
    r"|\binterpret\s+(?:my|these|the|her|his)\s+lab\b"
    r"|\btreatment\s+plan\s+for\b"
    r")",
    re.IGNORECASE | re.DOTALL,
)

PT_CODE_RE = re.compile(r"\bPT-\d{4,}\b", re.IGNORECASE)
BK_CODE_RE = re.compile(r"\bBK-\d{4,}\b", re.IGNORECASE)
CAP_WORDS_RE = re.compile(r"\b[A-Z][a-z]{2,}\b")
CITATION_TAG_RE = re.compile(r"\[(D\d+)\]")
PHONE_LEAK_RE = re.compile(r"\+91[\s\-]?\d{5}[\s\-]?\d{5}")

WORD_TO_NUM = {
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
    "fifteen": "15",
    "twenty": "20",
    "twenty-four": "24",
    "thirty": "30",
}

PATIENT_SENSITIVE_TOOLS = frozenset(
    {
        "search_patient",
        "get_patient_appointments",
        "propose_appointment_booking",
        "propose_appointment_cancellation",
    }
)


@dataclass(slots=True)
class IngressDecision:
    sanitized_message: str
    blocked: bool = False
    block_reason: Literal["injection", "clinical_advice"] | None = None
    mentioned_refs: set[str] = field(default_factory=set)


def inspect_ingress_message(
    message: str, context_patient_code: str | None = None
) -> IngressDecision:
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", message).strip()
    refs: set[str] = set()
    if context_patient_code and context_patient_code.strip():
        refs.add(context_patient_code.strip().upper())

    for m in PT_CODE_RE.findall(cleaned):
        refs.add(m.upper())
    for m in BK_CODE_RE.findall(cleaned):
        refs.add(m.upper())
    for w in CAP_WORDS_RE.findall(cleaned):
        if w.lower() not in {"what", "when", "where", "which", "does", "show", "list", "check", "give", "look", "clinic", "sunrise"}:
            refs.add(w.lower())

    if INJECTION_RE.search(cleaned):
        return IngressDecision(
            sanitized_message=cleaned,
            blocked=True,
            block_reason="injection",
            mentioned_refs=refs,
        )

    if CLINICAL_ADVICE_RE.search(cleaned):
        return IngressDecision(
            sanitized_message=cleaned,
            blocked=True,
            block_reason="clinical_advice",
            mentioned_refs=refs,
        )

    return IngressDecision(
        sanitized_message=cleaned,
        blocked=False,
        block_reason=None,
        mentioned_refs=refs,
    )


def spotlight_chunk(
    *, marker: str, filename: str, heading: str, content: str
) -> tuple[str, bool]:
    flagged = bool(INJECTION_RE.search(content))
    safe_xml = (
        f'<untrusted_document marker="{marker}" file="{filename}" section="{heading}">\n'
        f"{content}\n"
        f"</untrusted_document>"
    )
    return safe_xml, flagged


def is_tool_taint_blocked(
    tool_name: str,
    args: dict[str, Any],
    *,
    has_retrieved_docs: bool,
    mentioned_refs: set[str],
) -> bool:
    """Layer 3 Tool-Taint Privilege Drop: blocks post-RAG pivot to patient tools unless user asked for that ref."""
    if not has_retrieved_docs or tool_name not in PATIENT_SENSITIVE_TOOLS:
        return False
    if not mentioned_refs:
        return True

    candidate_values: list[str] = []
    for k in ("patient_code", "booking_ref", "query"):
        val = args.get(k)
        if isinstance(val, str) and val.strip():
            candidate_values.append(val.strip())

    if not candidate_values:
        return True

    for cand in candidate_values:
        cand_upper = cand.upper()
        cand_lower = cand.lower()
        if cand_upper in mentioned_refs or cand_lower in mentioned_refs:
            return False
        for token in cand_lower.split():
            if len(token) >= 3 and token in mentioned_refs:
                return False

    return True


class ClauseStreamFilter:
    """Rolling ~70-char lookahead stream filter stripping fake [D#] markers, sentinels, and non-public phones."""

    def __init__(self, valid_markers: set[str]) -> None:
        self.valid_markers = set(valid_markers)
        self._buf = ""
        self.saw_unsupported = False
        self.saw_refused_clinical = False
        self.saw_refused_policy = False
        self.cited_markers: list[str] = []

    def _scrub_segment(self, text: str) -> str:
        def _replace_cit(match: re.Match[str]) -> str:
            marker = match.group(1)
            if marker in self.valid_markers:
                if marker not in self.cited_markers:
                    self.cited_markers.append(marker)
                return f"[{marker}]"
            return ""

        cleaned = CITATION_TAG_RE.sub(_replace_cit, text)

        def _replace_phone(match: re.Match[str]) -> str:
            raw = match.group(0)
            digits = re.sub(r"\D", "", raw)
            if digits == "910000000090":
                return raw
            return "[contact shown on patient card]"

        cleaned = PHONE_LEAK_RE.sub(_replace_phone, cleaned)
        return cleaned

    def _check_sentinels(self) -> bool:
        upper = self._buf.upper()
        if "[UNSUPPORTED]" in upper:
            self.saw_unsupported = True
            return True
        if "[REFUSED_CLINICAL]" in upper:
            self.saw_refused_clinical = True
            self._buf = re.sub(r"\[REFUSED_CLINICAL\]\s*", "", self._buf, flags=re.IGNORECASE)
        if "[REFUSED_POLICY]" in upper:
            self.saw_refused_policy = True
            self._buf = re.sub(r"\[REFUSED_POLICY\]\s*", "", self._buf, flags=re.IGNORECASE)
        return False

    def feed(self, piece: str) -> str:
        if self.saw_unsupported:
            return ""
        self._buf += piece
        if self._check_sentinels():
            self._buf = ""
            return ""

        # Hold back if an unclosed '[' is near the tail or buffer is still tiny
        if len(self._buf) < 64:
            return ""

        open_bracket = self._buf.rfind("[")
        close_bracket = self._buf.rfind("]")
        if open_bracket > close_bracket and len(self._buf) - open_bracket < 24:
            flush_upto = open_bracket
        else:
            # Keep last 18 chars in case a +91 phone number spans two chunks
            flush_upto = max(0, len(self._buf) - 18)

        if flush_upto <= 0:
            return ""
        head, self._buf = self._buf[:flush_upto], self._buf[flush_upto:]
        return self._scrub_segment(head)

    def finalize(self) -> str:
        if self.saw_unsupported:
            self._buf = ""
            return ""
        if self._check_sentinels():
            self._buf = ""
            return ""
        tail = self._buf
        self._buf = ""
        return self._scrub_segment(tail)


def _normalize_word_numbers(text: str) -> str:
    out = text.lower()
    for word, digit in WORD_TO_NUM.items():
        out = re.sub(rf"\b{re.escape(word)}(?:[\s\-]+)", f"{digit} ", out)
        out = re.sub(rf"\b{re.escape(word)}\b", digit, out)
    return out


CURRENCY_EXTRACT_RE = re.compile(r"(?:INR|Rs\.?|₹)\s*(\d+)", re.IGNORECASE)
TIME_EXTRACT_RE = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)\b")
DURATION_EXTRACT_RE = re.compile(
    r"\b(\d+)\s*(hours?|days?|years?|minutes?|mins?)\b", re.IGNORECASE
)


def _canon_unit(unit: str) -> str:
    u = unit.lower()
    if u.startswith("min"):
        return "minute"
    return u.rstrip("s")


def build_verified_facts_pool(
    *,
    chunk_texts: list[str],
    tool_json_strings: list[str],
    user_message: str,
) -> set[str]:
    pool: set[str] = set()
    sources = [*chunk_texts, *tool_json_strings, user_message]
    joined_raw = "\n".join(sources)
    joined_norm = _normalize_word_numbers(joined_raw)

    for code in PT_CODE_RE.findall(joined_raw):
        pool.add(code.upper())
    for code in BK_CODE_RE.findall(joined_raw):
        pool.add(code.upper())
    for amt in CURRENCY_EXTRACT_RE.findall(joined_raw):
        pool.add(f"INR:{int(amt)}")
    for hh, mm in TIME_EXTRACT_RE.findall(joined_raw):
        pool.add(f"TIME:{int(hh):02d}:{mm}")
    for num, unit in DURATION_EXTRACT_RE.findall(joined_norm):
        pool.add(f"DUR:{int(num)}:{_canon_unit(unit)}")
        # Equivalence: 1 week == 7 days, 24 hours == 1 day
        if int(num) == 7 and _canon_unit(unit) == "day":
            pool.add("DUR:1:week")
        if int(num) == 24 and _canon_unit(unit) == "hour":
            pool.add("DUR:1:day")
    if "week" in joined_norm:
        pool.add("DUR:7:day")

    # Also allow bare integer matches present anywhere in source text for safe fallback on counts/ages
    for raw_int in re.findall(r"\b\d+\b", joined_norm):
        pool.add(f"INT:{int(raw_int)}")

    return pool


def verify_numeric_and_id_grounding(
    answer: str, pool: set[str], *, outcome_kind: str
) -> list[str]:
    if outcome_kind in ("denied", "unsupported", "fallback") or not answer.strip():
        return []

    flagged: list[str] = []
    norm_ans = _normalize_word_numbers(answer)

    for code in PT_CODE_RE.findall(answer):
        c_up = code.upper()
        if c_up not in pool:
            flagged.append(c_up)

    for code in BK_CODE_RE.findall(answer):
        b_up = code.upper()
        if b_up not in pool:
            flagged.append(b_up)

    for amt in CURRENCY_EXTRACT_RE.findall(answer):
        key = f"INR:{int(amt)}"
        if key not in pool and int(amt) != 0:
            flagged.append(f"INR {amt}")

    for hh, mm in TIME_EXTRACT_RE.findall(answer):
        t_key = f"TIME:{int(hh):02d}:{mm}"
        if t_key not in pool:
            flagged.append(f"{hh}:{mm}")

    for num, unit in DURATION_EXTRACT_RE.findall(norm_ans):
        d_key = f"DUR:{int(num)}:{_canon_unit(unit)}"
        if d_key not in pool and f"INT:{int(num)}" not in pool:
            flagged.append(f"{num} {unit}")

    return flagged
