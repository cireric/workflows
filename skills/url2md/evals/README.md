# url2md evals

`evals.json` is the skill-level eval set described by `skill-creator`.
Use it with the with-skill vs baseline workflow; these prompts exercise
the real agent workflow, not only the TypeScript unit tests.

The live cases need Chrome and network access. For deterministic checks,
run `npm test`; the `evals/` set is intentionally not executed by the
unit-test suite.

Cases 6–13 use `example.org` as a placeholder, not a live dependency. In both
runs substitute the same local HTTP fixture origin and use isolated output
folders per case. Start the self-contained server from the skill root:

```sh
node --input-type=module -e 'import {createServer} from "node:http"; import {fixture} from "./evals/fixture.ts"; createServer(fixture).listen(8787,"127.0.0.1")'
```

Use `http://127.0.0.1:8787` instead of `https://example.org` in each prompt.
Seed only case 9 with an archive of `/post`. Compare CLI invocations, reported outcomes, written files
and tool counts against each expectation. Record real-site blocks separately
from content fidelity failures.
