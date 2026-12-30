# Content source bank

This directory is reserved for the editable question source bank (trivia, Fermi estimates, name-one prompts, answers, sources and editorial notes) as the project moves toward a versioned content pipeline.

For now the runtime bank is still [`public/questions.js`](../public/questions.js) — the browser loads it directly with no build step, and `tests/logic.test.js` validates it. When the source bank lands here, a script will generate or validate `public/questions.js` from it.
