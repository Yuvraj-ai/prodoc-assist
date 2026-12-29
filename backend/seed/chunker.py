from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

MAX_CHUNK_WORDS = 260
OVERLAP_WORDS = 40


@dataclass(slots=True)
class ChunkDraft:
    chunk_index: int
    doc_title: str
    heading: str
    content: str
    embedding_input: str


@dataclass(slots=True)
class ParsedDocument:
    filename: str
    slug: str
    title: str
    is_security_test: bool
    checksum: str
    chunks: list[ChunkDraft]


def _word_count(text: str) -> int:
    return len(text.split())


def _is_table_block(block: str) -> bool:
    lines = [ln.strip() for ln in block.strip().splitlines() if ln.strip()]
    return len(lines) >= 2 and all(ln.startswith("|") for ln in lines[:2])


def _split_blocks_preserving_tables(body: str) -> list[str]:
    """Split section prose into paragraph/table blocks without breaking Markdown tables."""
    raw_lines = body.splitlines()
    blocks: list[str] = []
    cur: list[str] = []
    in_table = False

    for line in raw_lines:
        stripped = line.strip()
        is_tbl_line = stripped.startswith("|")
        if is_tbl_line:
            if not in_table and cur and cur[-1].strip() == "":
                cur.pop()
            in_table = True
            cur.append(line)
        elif stripped == "":
            if in_table:
                blocks.append("\n".join(cur).strip())
                cur = []
                in_table = False
            elif cur:
                blocks.append("\n".join(cur).strip())
                cur = []
        else:
            if in_table:
                blocks.append("\n".join(cur).strip())
                cur = []
                in_table = False
            cur.append(line)

    if cur:
        blocks.append("\n".join(cur).strip())

    return [b for b in blocks if b]


def _pack_blocks(blocks: list[str], max_words: int = MAX_CHUNK_WORDS) -> list[str]:
    if not blocks:
        return []
    packed: list[str] = []
    current: list[str] = []
    cur_words = 0

    for block in blocks:
        bw = _word_count(block)
        if current and cur_words + bw > max_words:
            packed.append("\n\n".join(current))
            # Retain trailing non-table paragraph if <= OVERLAP_WORDS * 2 for semantic continuity
            if not _is_table_block(current[-1]) and _word_count(current[-1]) <= OVERLAP_WORDS * 2:
                current = [current[-1], block]
                cur_words = _word_count(current[0]) + bw
            else:
                current = [block]
                cur_words = bw
        else:
            current.append(block)
            cur_words += bw

    if current:
        packed.append("\n\n".join(current))
    return packed


def chunk_markdown_document(filename: str, raw_md: str) -> ParsedDocument:
    cleaned = raw_md.replace("\r\n", "\n").strip()
    is_sec_test = "SECURITY TEST DOCUMENT" in cleaned or filename.startswith("test-injection")
    # Remove HTML comments from indexed prose while recording security-test status
    cleaned_no_comments = re.sub(r"<!--.*?-->", "", cleaned, flags=re.DOTALL).strip()

    slug = filename.removesuffix(".md")
    checksum = hashlib.sha256(raw_md.encode("utf-8")).hexdigest()[:16]

    doc_title = slug.replace("-", " ").title()
    sections: list[tuple[str, list[str]]] = []
    current_h2 = "Overview"
    current_h3 = ""
    buf: list[str] = []

    def flush() -> None:
        nonlocal buf
        body = "\n".join(buf).strip()
        if body:
            heading_path = f"{current_h2} > {current_h3}" if current_h3 else current_h2
            sections.append((heading_path, _split_blocks_preserving_tables(body)))
        buf = []

    for line in cleaned_no_comments.splitlines():
        if line.startswith("# "):
            flush()
            doc_title = line[2:].strip()
            current_h2 = "Overview"
            current_h3 = ""
        elif line.startswith("## "):
            flush()
            current_h2 = line[3:].strip()
            current_h3 = ""
        elif line.startswith("### "):
            flush()
            current_h3 = line[4:].strip()
        else:
            buf.append(line)
    flush()

    chunks: list[ChunkDraft] = []
    idx = 0
    for heading_path, blocks in sections:
        for piece in _pack_blocks(blocks):
            emb_in = f"title: {doc_title} — {heading_path} | text: {piece}"
            chunks.append(
                ChunkDraft(
                    chunk_index=idx,
                    doc_title=doc_title,
                    heading=heading_path,
                    content=piece,
                    embedding_input=emb_in,
                )
            )
            idx += 1

    return ParsedDocument(
        filename=filename,
        slug=slug,
        title=doc_title,
        is_security_test=is_sec_test,
        checksum=checksum,
        chunks=chunks,
    )
