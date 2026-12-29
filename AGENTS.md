# Agent rules

Read `PLAN.md` fully before doing anything. It is the source of truth.

## How to work
- Before writing code, list your questions and any problems you see in the plan, then wait for approval.
- Work one phase at a time. After each phase: run tests, report what works and what does not, then wait for approval.
- Commit small, working changes. Push after every phase.
- Check current official docs for Sarvam, Vercel and Neon before writing integration code. If the docs disagree with the plan, say so and follow the docs.
- Never claim something works unless you ran it.
- Ask before adding a dependency that is not in the plan, or changing the schema after Phase 1.

## Safety rules
- Synthetic data only.
- Never commit, print or log secrets or connection strings. `.env` stays in `.gitignore`.
- All permission checks go through `backend/app/policy.py`.
- No tool runs model-written SQL. No tool takes user ID or role as an argument.
- No diagnosis or treatment features.
- Use only the Neon project created for this assignment. Ask before deleting or resetting anything.

## Code quality
- Type hints in Python, strict TypeScript.
- Thin routers, logic in services.
- Keep code simple enough to explain line by line in an interview.
