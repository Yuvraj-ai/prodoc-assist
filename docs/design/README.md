# System Design Specifications Index

Authoritative modular architecture specs for the **Prodoc AI — Healthcare Patient Management & Grounded AI Assistant** platform:

1. **[01 — Seed Data & Database Schema](./01-seed-data-and-schema.md)**  
   5-persona roster (`admin`, `front_desk`, `dr_a`, `dr_b`, `dr_c`), 36 patients (isolated + shared-care + cancelled-care RBAC cohorts), ~90 clock-aware appointments, 14-document clinic handbook (~140+ chunks), 5-status state machine (`scheduled → checked_in → completed | cancelled | no_show`), and complete Postgres 16 DDL (`tsvector` + `vector(768)` HNSW).
2. **[02 — REST API, Validation, Auth & `policy.py`](./02-api-and-policy.md)**  
   Centralized query-scoped `policy.py`, anti-probing `EXISTS` audit pattern, 30-day / `09:00–17:30` IST slot rules, `<24h` late-cancel fee metadata, stateless DB rate-limiting, `httpOnly` JWT + CSRF middleware, and complete REST endpoint catalog.
3. **[03 — Frontend Screens, Visual System & Data Contracts](./03-frontend-screens.md)**  
   Prodoc Cobalt (`#1D5AE6`) Light + Dark token system, `Geist` + `Geist Mono` typography, Bottom-Center Frosted Iridescent `Ask Prodoc AI` Pill → Window-in-Window workspace (centered-to-docked composer choreography), `Board | List` Appointments scheduler, and role-tailored `Clinic Flow` vs `Provider Day Sheet` dashboards.
4. **[04 — LangGraph Architecture, Streaming Protocol & AI Tool Suite](./04-langgraph-and-tools.md)**  
   6-node `StateGraph`, Neon `NullPool` short-transaction rule, adaptive `sarvam-105b` `reasoning_effort` (`"low"` → `None`), 10-turn sanitized DB memory, SSE protocol (incl. `replace_answer`), and 7 orthogonal tools (5 Read + 2 Human-Confirmed Proposals).
5. **[05 — Guardrails, Middlewares, Hybrid RAG Algorithms & Prompts](./05-guardrails-rag-and-prompts.md)**  
   5-layer defense-in-depth stack, Tool-Taint Privilege Drop (defeating indirect prompt injection under authorized roles), Heading AST + Breadcrumb Dual-Indexing (`ts_rank_cd` + Sarvam `embeddinggemma-2` Weighted RRF + Advisory Missing-Qualifier Detector), Clause Lookahead Micro-Buffer + Numeric/Fact Verifier, and verbatim production prompts.
6. **[06 — Deployment, Evaluation Suite, Testing & Local Docker](./06-deployment-evals-and-devops.md)**  
   Single-project Vercel deployment (`frontend/dist` + `/api/index.py` + `api/requirements.txt`, `<50 MB` bundle), Neon pooled vs direct config, `pytest` security/grounding suite, 27-case deterministic `evals/run.py` harness, and `docker-compose.yml` offline setup.
