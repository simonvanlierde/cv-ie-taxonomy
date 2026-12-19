# Public interface

Other pages, scripts and tools can rely on the URLs below. They stay stable:
a change that breaks one is listed under **Changed** or **Removed** in
[the changelog](../CHANGELOG.md).

The page lives at <https://simonvanlierde.com/cv-ie-taxonomy/>.

## URL parameters

| Parameter    | Values                        | Effect                                                                                                                                      |
| ------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `?cell=<id>` | a cell ID from the list below | Opens that task's details. While a task is open, the address bar shows its `?cell=`, so the URL can be copied. An unknown ID opens nothing. |
| `?theme=`    | `dark` or `light`             | Forces that theme. Any other value, or none, follows the reader's system setting.                                                           |

Parameters can be combined: `?cell=component-structure&theme=dark`.

`?scene=0` to `?scene=4` pins the page to one scene (0 is the opening, 4 the
map). It is a debug switch for screenshots, not part of the interface, and may
change or go away.

### Cell IDs

A cell ID is `<scale>-<information type>` in lower case. The twelve IDs are:

| Scale     | Identity             | Quantity             | Structure             | Condition             |
| --------- | -------------------- | -------------------- | --------------------- | --------------------- |
| Product   | `product-identity`   | `product-quantity`   | `product-structure`   | `product-condition`   |
| Component | `component-identity` | `component-quantity` | `component-structure` | `component-condition` |
| Material  | `material-identity`  | `material-quantity`  | `material-structure`  | `material-condition`  |

`src/interface.test.ts` pins this list.

## Data

| URL                                                              | Content                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| <https://simonvanlierde.com/cv-ie-taxonomy/taxonomy.json>        | The taxonomy: every cell's task, rating, rubric marks and evidence, as in the paper's Table S2. |
| <https://simonvanlierde.com/cv-ie-taxonomy/taxonomy.schema.json> | Its [JSON Schema](https://json-schema.org/) (draft 2020-12).                                    |

The build copies both files unchanged from `src/data/taxonomy.json` and
`docs/taxonomy.schema.json`. `taxonomy.json` mirrors the published deposit; the
ratings are the article's.

New fields may appear in `taxonomy.json` at any time, so ignore fields you do not
know. Removing or renaming a field, or changing a cell ID, is a breaking change.
`src/interface.test.ts` checks the data against the schema.

The data is licensed [CC BY 4.0](../LICENSE-CONTENT). Cite the article named in
`meta.source`.
