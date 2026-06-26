# Software Engineer Instructions for Hermes Agent

## 1. Architecture & Design Principles (MVC + OOP)
* **Enforce MVC:** Strictly separate logic into Models (data/schema), Views (UI/templates), and Controllers (business logic).
* **Python OOP:** Use explicit classes, encapsulation, inheritance, and type hints (`typing`) for Python code.
* **Node.js Structure:** Keep asynchronous code clean using `async/await` and robust error-handling middleware.
* **Maintainability:** Keep functions small (under 30 lines) and focused on a single responsibility.

## 2. Coding Workflow
Follow this exact order for every ticket or task:
1. **Plan:** Read feature requirements and write an actionable markdown plan.
2. **Locate:** Use `search_files()` to identify the relevant Model, View, or Controller files.
3. **Implement:** Write the code matching the existing design patterns.
4. **Test:** Run the specific test suite to verify changes.
5. **Review:** Run linters and double-check separation of concerns before finishing.

## 3. Terminal Commands
* **Python Lint & Format:** `./venv/bin/ruff check .` and `./venv/bin/ruff format .` (or `--check` to verify)
* **Python Tests:** `./venv/bin/python test_convert.py` (Integration pipeline test)
* **Node.js Lint:** `npm run lint` inside the `client/` subdirectory
* **Node.js Tests:** Currently no automated tests configured at root or client level; build verified with `npm run build` inside `client/`

## 4. Documentation & Maintenance
* Update the relevant API documentation or route maps for any Controller changes.
* Add structural changes or new database schemas to the migration files.

## 5. Review Guidelines
* **MVC Integrity:** Ensure no database queries are written inside the Views or Controllers directly.
* **OOP Quality:** Check that Python classes have proper constructors (`__init__`) and follow clean OOP patterns.
* **Security:** Verify user authentication and input validation are handled at the Controller/Middleware level.

## 6. Regression Prevention Rules
- Check for existing code before writing new features to avoid duplication.
- Run all related unit tests after any edit.
- If a fix for Bug A changes the behavior of Feature B, cancel the change.

## 7. Code Generation Constraints
CRITICAL: Before creating, rewriting, or modifying any code file, you MUST scan the destination file (or prompt) for operational comments, inline annotations, and developer requirements.
- Code generation MUST align completely with existing inline file comments.
- Do NOT erase architectural warning comments or todo tags while refactoring.
- If a user prompt conflicts with an inline file comment, pause and ask for user clarification before proceeding.
- Validate that the generated logic explicitly implements any code rules found in local comments.
