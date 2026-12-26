# Visual Intelligence Engine

The story page presents the visual before the written explanation. The planner runs after quality control in LangGraph and adds a versioned specification to the verified draft. It reuses the same verified story record and cache as the written summary. The public story endpoint can plan an explanation for older records on demand.

## Planning and rendering

The planner works from the verified story, its claims, and source links. It selects an approved media asset when the story cites that asset’s original page. Otherwise, it looks for comparable measurements, dated milestones, an explicit before-and-after change, or documented system components. A research story can use a knowledge map. Workflow cues select an animated process. Other stories use a concept explainer or illustrated steps. The demo includes each supported type.

| Type                           | What the reader can do                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Workflow                       | Play, pause, or step through an AI process, with an explanation and evidence at each stage.                      |
| Benchmark                      | Switch metrics, inspect a model’s reported score, and open a data table.                                         |
| Timeline                       | Select source-dated milestones to see how a technology developed.                                                |
| Before and after               | Switch between two qualitative conditions and inspect the evidence for each.                                     |
| Architecture and knowledge map | Select a node to read the system detail or claim and inspect its relationships.                                  |
| Concept and steps              | Explore an explanation scene by scene or move through an illustrated guide at your own pace.                     |
| Media                          | View a reviewed observation, photo, screenshot, or captioned video with its origin, creator credit, and license. |

The JSON carries a type, version, title, caption, accessibility description, evidence references, and the data appropriate for the selected renderer. A reference such as `s1` resolves to the corresponding story source. A reference such as `c1` resolves to a verified claim and its original URLs. Pydantic validates the story on the API, and Zod checks the specification at the frontend boundary. Data selects trusted React components. Rendering uses SVG for diagrams, Motion for transitions, and Recharts for bars. Each uses textual captions and keyboard-operable controls. Reduced-motion mode keeps manual stepping and suppresses playback and transitions.

## Dates and measurements

A chart point must match a verified claim’s model, test, value, unit, evaluation conditions, and measurement origin. A series needs two or more matching models from a comparable source report. The verification stage accepts a live benchmark fact only when the exact supporting passage connects that model to that value and unit and includes the test and evaluation conditions. A timeline entry requires a date tied to a verified claim. The planner uses a qualitative explanation when comparable measurements or dated milestones are missing.

The demo benchmark uses the dated GPT-5 launch report. It separates GPQA Diamond without tools from SWE-bench Verified and labels both as vendor-reported. OpenAI reported high reasoning effort and excluded 23 of the 500 coding tasks that did not run on its infrastructure. [OpenAI’s developer launch report](https://openai.com/index/introducing-gpt-5-for-developers/)

## Approved media

Register a reviewed item in `packages/schemas/visual-media.json` and place the approved asset under the web app’s public image or media folder. A plan references the registered identifier. The asset record carries the original source, creator credit, license, and governing policy. Video records also require a caption file and a transcript. Match product screenshots and documentary footage to their recorded origin.

The TWA 7 visual uses the original ESA/Webb screen-size JPEG as a documentary observation. The caption explains the masked star, candidate planet, and background source. The adjacent credit reproduces the required attribution, and the license links to CC BY 4.0. The planner selects media exclusively from the committed asset registry. [Original observation](https://esawebb.org/images/weic2512/) · [ESA/Webb reuse policy](https://esawebb.org/copyright/)

## Share cards

Open **Social card** from a story’s action bar. Choose the 1200 × 1200 LinkedIn layout or the 1600 × 900 X layout, then download a PNG. Both show the story headline, three distinct published insights, attribution, and NXT branding. The card renders in the browser using the same canvas for preview and export. It draws text and lines locally and keeps licensed visual assets outside the card.

## Verification

The Python fixtures test measured-value mismatches, conflicting evaluation conditions, unsupported dates, arbitrary media IDs, and markup. The browser suites test interactions and responsive layouts and inspect the PNG signature and dimensions in both export formats.
