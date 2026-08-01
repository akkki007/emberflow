# Convenience targets. On Windows without make, run the commands directly —
# they are all one-liners.

VENV := .venv/Scripts

.PHONY: install mock test contracts types

install:
	python -m venv .venv
	$(VENV)/python -m pip install -e ".[dev]"

mock:
	$(VENV)/python -m uvicorn mock.main:app --reload --port 8000

test:
	$(VENV)/python -m pytest -q

# Regenerate the committed schemas. Run after any change under contracts/.
contracts:
	$(VENV)/python scripts/export_openapi.py

# Regenerate the frontend's TypeScript types from those schemas.
types: contracts
	cd web && npm run gen:types
