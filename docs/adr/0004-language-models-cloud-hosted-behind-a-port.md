# 0004. Language models: cloud-hosted models behind one port, two adapters, the model chosen by comparison

| | |
|---|---|
| **Status** | Accepted — first confirmed by the product owner on 22 November 2026; revised and confirmed on 23 November 2026 |
| **Revision** | The first version made free tiers and a model on the developer's machine the main route. The owner then stated that the machine is too weak for that and that a small spend on cloud models is acceptable. The port is unchanged; what stands behind it changed. See [what changed](README.md#changes-after-the-independent-review) |
| **Amended** | 1 December 2026, by the owner's decision — models are free by default and a paid one is the owner's decision case by case; OpenRouter is named as a host; which model does which task is configuration that is data, and the comparison harness stays as a tool. See [what changed](README.md#changes-after-the-emphasis-moved-to-local-development) |
| **Amended** | Amended on 15 December 2026 by the session under the owner's rule of 14 December 2026 — the first adapter built is the OpenAI-compatible one, and the show of S1.11-01 prepares its Dossiers and Stories on Groq's free tier with `openai/gpt-oss-20b` and `openai/gpt-oss-120b` until the comparison of point 4 chooses; see point 15 |
| **Fork** | #9 "Language models" ([PRODUCT-SPEC §10.2](../PRODUCT-SPEC.md#102-decision-forks)) |
| **Requirements** | `NFR-23`, `NFR-39`, `NFR-16`, `NFR-11`, `NFR-22`, `NFR-33`, `KNW-4`, `KNW-5`, `KNW-7`, `KNW-8`, `KNW-19`, `KNW-20`, `KNW-22`, `RTE-2`, `NFR-36` |

This record decides *how* models are reached and *where* they run. The statement verifier (fork #10) and speech (fork #11) are decided separately.

## Context

- Language models do two kinds of work.
  - **Preparation**, in the background with no person present: extracting facts from Belarusian, Russian and English sources and generating Stories in Russian and English (`KNW-4…8`, `KNW-20`).
  - **At request time**, on behalf of a person: turning a Wish into a closed set of constraints (`RTE-2`, `NFR-36`); "ask the guide" follows in S3 (`KNW-22`).
- The first market is Belarus, so the people served are located there. The account is registered in Poland and the developer works from Poland (owner's statement, 23 November 2026).
- The model must be replaceable, including a different provider per region (`NFR-23`); requests carry no identifier of the person (`NFR-16`).
- The owner's spending ceiling is USD 20 for everything; model spend for the first city should be a few dollars. Evaluation runs are to stay few and small.

### What the providers' own pages say (read 22–23 November 2026)

| Subject | Finding | Source |
|---|---|---|
| OpenAI, Anthropic, Gemini API (AI Studio) | Belarus is unsupported. The wording covers the developer's own location as well as end users: Anthropic counts use "by persons while physically located in an unsupported region, including users and personnel of otherwise supported entities" as unsupported; OpenAI may block an account for "accessing or offering access" outside its list; Gemini may be accessed, and offered to users, only "within an available region". | [OpenAI](https://developers.openai.com/api/docs/supported-countries), [Anthropic](https://www.anthropic.com/supported-countries), [Gemini terms](https://aistudio.google.com/docs/terms) |
| Vertex AI on Google Cloud | Governed by the Google Cloud terms, which have no country list for generative models; Google's own regions page for the Gemini API points developers outside its list to Google Cloud. Generative services may not be used in services "directed towards or … likely to be accessed by" people under 18. | [service terms](https://cloud.google.com/terms/service-terms), [Gemini regions](https://aistudio.google.com/docs/available-regions) |
| Groq | No country list; compliance with export-control law; no clause on the location of the developer or of end users. Strict JSON-schema output. | [services agreement](https://console.groq.com/docs/legal/services-agreement) |
| Mistral, DeepSeek, Together | No country list; clauses about comprehensively sanctioned countries, which name neither Belarus nor Russia. | providers' terms |
| Fireworks, GigaChat | Fireworks excludes residents of any country under US sanctions; GigaChat accepts only residents of Russia. | providers' terms |
| OpenRouter | Not read. Added on 1 December 2026 at the owner's naming: one key in front of many hosts and models, free ones among them, over the OpenAI protocol. Its terms on the location of the developer and of end users, and what its free models do with the prompts they receive, are in "Not verified" below. | — |

### Prices and what they mean for the first city

Preparing 300 Places is estimated at 23.1 million input and 2.5 million output tokens (77 000 and 8 300 per Place). Prices are per million tokens, input / output.

| Route | Model | Price | 300 Places |
|---|---|---|---|
| Groq | gpt-oss-20b | 0.075 / 0.30 | USD 2.48 |
| Groq | gpt-oss-120b | 0.15 / 0.60 | USD 4.96 |
| DeepSeek | flash, off-peak | 0.15 / 0.60 | USD 4.96 |
| AWS Bedrock | Qwen3-235B, batch | 0.145 / 0.58 | USD 4.79 |
| Together | DeepSeek V4.1 Flash | 0.30 / 1.20 | USD 9.92 |
| Vertex AI | Gemini 3.1 Flash-Lite | 0.25 / 1.50 | USD 9.51 |

A thousand Wish interpretations cost between USD 0.05 and USD 0.43 on any of them.

### What is known about quality

- On a Russian knowledge benchmark (MMLU-ProX, 5-shot): DeepSeek-V3 74.9, Qwen3-235B 72.9, Qwen3-32B 68.0, Mistral Small 3.1 59.2. No Russian score exists for gpt-oss, for Gemini Flash-Lite or for Mistral Small 4.
- On a grounded-summary hallucination board, which is English only: Gemini 2.5 Flash-Lite 3.3 %, Qwen3-8B 4.8 %, gpt-oss-120b 14.2 %.
- No evaluation of any model on reading Belarusian sources was found.

The evidence does not single out a model.

### A model on the developer's machine

No measurement exists for the developer's exact processor. On chips of the same generation an 8–9B model generates 14–15 tokens a second and a dense 27B model 3.6. That puts one Place at 7–15 minutes and Minsk at 35–75 hours, and a Wish interpretation by a 3–4B model at 7–9 seconds. Intel archived its own library for these chips in January 2026. A local model is not a workable main route.

## Options considered

| Option | For | Against |
|---|---|---|
| **A. Cloud models behind the port, two adapters, model chosen by a comparison** | Costs a few dollars; both model families can be compared on our own material; replaceability is exercised from the first day | Paid; Preparation depends on providers; one new account |
| **B. Open-weight models in the cloud only** | About USD 5 for Minsk; several hosts serve the same model, so no provider can switch the product off | Drops the candidate with the best known hallucination figure; the cheapest open model has no Russian data |
| **C. Everything on Vertex AI** | One account, no keys | Wish interpretation faces the person, and Google's terms exclude services likely to be accessed by minors; one closed vendor; replaceability only on paper |
| **D. Free tiers and a local model** (the first version of this record) | USD 0 | 35–75 hours of laptop time for Minsk, or weeks on free quotas; rejected by the owner |

## Decision

Option A.

1. **One port, `LanguageModel`:** a chat completion whose output is constrained by a JSON Schema.
2. **Two adapters exist from S1.**
   - *Vertex AI* (Gemini) through the Google Cloud account the system already has; no key to store in the cloud. On the developer's machine, where Preparation now runs first, the adapter uses the owner's own application-default credentials, and the project is created when the adapter is built, ahead of the rest of the cloud environment.
   - *OpenAI-compatible*, for hosts of open-weight models; Groq is the first host, and any other host of the same protocol is a change of address and key — OpenRouter, which the owner named on 1 December 2026, is such a host, and gives the comparison of point 4 many models behind one key, free ones among them. Through it only models are used that point 8 does not exclude: it is a way to reach open-weight models, not a way round the providers that do not serve Belarus.
3. **Wish interpretation runs on a small open model on Groq**, with strict JSON-schema output. It is not placed on Vertex AI, because it faces the person.
4. **The model for Preparation is chosen by a comparison on ten Places of Minsk** between Gemini Flash-Lite on Vertex AI and a strong open model of the Qwen3-235B or DeepSeek class. Further candidates, free or paid, join the comparison when the owner asks for them. The owner reads the results. What is compared: facts extracted from Belarusian sources, the share of statements that survive the check of [ADR-0013](0013-statement-verification-entailment-model-then-judge.md), and how the Stories read. The comparison costs cents.
5. **The judge of ADR-0013 is a model of a different family from the generator** — with two adapters in place that is a configuration choice.
6. **No model runs on the developer's machine as part of the product.** In the local environment the port is served by an adapter that replays recorded responses; a developer may point it at a cloud adapter with a key of their own (`NFR-33`).
7. **Spend is capped by the system, not by attention:** the cost ledger of [ADR-0012](0012-preparation-pipeline-durable-workflows-on-postgres.md) holds a monthly token budget per provider, and Preparation stops when it is reached (`NFR-22`, [ADR-0024](0024-runtime-rules-under-scale-to-zero-and-the-spending-envelope.md)).
8. **OpenAI, Anthropic and the Gemini API are not used.** An adapter for another region can be added later without touching the rest (`NFR-23`).
9. **Every generated artefact records the model and its version** — required for reproducibility of place scoring (`RTE-8` rule) and for cost per component (`KNW-19`).
10. **Privacy (`NFR-16`).** A request contains only the text the task needs: no identifier of the person and no location finer than the city. Keys stay on the server.
11. **Evaluation economy.** Test sets are small and fixed (Wish → constraints for `NFR-36`; a sample of statements for `NFR-18`). Responses are cached by model and prompt; automated checks replay the cache and never call a model.
12. **Degradation (`NFR-11`).** With no model reachable, a Wish is reported as not understood and the Route is built from the Profile alone; Preparation steps wait and resume.
13. **Which model does which task is configuration that is data** (`NFR-39`): for each task — extraction, generation, the judge, scoring, naming, the Wish — the adapter, the address of its host, the model and its parameters. Changing it needs no change of code and no release. The harness of the comparison of point 4 is not thrown away after it: it takes any two entries of that configuration and any fixed sample and reports them side by side with their cost, from recordings or, at the owner's word, live. A model is tried that way before it replaces the current one.
14. **Free where it is good enough, paid by the owner's yes.** For every task a free tier or a free model is tried first, and it is the default where the comparison shows no loss — not where it would mean weeks of waiting on a quota, which is why option D was rejected. The spend already decided stands: Preparation of the first city for a few dollars ([ADR-0024](0024-runtime-rules-under-scale-to-zero-and-the-spending-envelope.md)). Beyond it, where a paid model would be noticeably better, the difference and the price are put to the owner, who decides case by case; the budget of point 7 holds either way.
15. **The first adapter, and the models of the show** (amended on 15 December 2026 by the session under the owner's rule of 14 December 2026). The OpenAI-compatible adapter of point 2 is built first (`openai-compatible`, chosen by `LANGUAGE_MODEL_ADAPTER`); its host, the name of the variable that holds its key and the model of each task are configuration (point 13). Until the comparison of point 4 (S1.4-06) chooses the model for Preparation, the show of S1.11-01 runs on Groq's free tier: `openai/gpt-oss-20b` splits an article into facts and `openai/gpt-oss-120b` writes the Stories, both with a low reasoning effort. Why these: Groq holds both to a JSON Schema by constrained decoding (`strict: true`, every field required, no other field), which the port asks for (point 1); the larger one writes Russian well, which the Stories need; both are free, and each has its own daily limit — 200 000 tokens a day, 8 000 a minute, read on 15 December 2026 — so the literal task on the smaller model leaves the larger one's day to the Stories, and the fifty Places of the show fit in about one day of both. They are open-weight models served by Groq, not a service of OpenAI, so point 8 does not exclude them. The adapter sends one call at a time, obeys "retry after" and fails a call whose wait is longer than it waits, so that Preparation stops and resumes (point 12). The replay adapter stays the default of every other environment and of every test.

## Consequences

- Preparing Minsk costs an estimated USD 5–10 and takes hours of unattended cloud work, not days of laptop time.
- Preparation now depends on external providers being reachable and on their terms staying as they are. Two adapters in use limit the damage of losing one.
- Story quality still rests on the statement check and on Curator verification, which the Reference City requires anyway.
- The 90 % target of `NFR-36` with a small model is unproven until measured on the labelled set.

## Not verified

- OpenRouter: whether its terms allow a developer in Poland serving people in Belarus, whether it can be paid for, and whether its free models keep or train on the prompts they receive. A request holds no identifier of a person and no location finer than the city (point 10), so what is at stake is the text of sources and Stories.
- Whether the three closed providers allow content generated in the background to be delivered to people in Belarus. With the developer in Poland this is the one open question for using them in Preparation, and none of their texts answers it; they stay excluded unless a provider confirms it in writing. Not needed for this decision.
- That Belarus is not "comprehensively sanctioned" in the sense of the clauses of Groq, Mistral, DeepSeek and Together — a legal reading, deferred with §9.3.
- The absence of a country restriction for generative models on Google Cloud: none was found, which is not proof.
- JSON-schema support, rate limits and minimum top-ups of most providers; current prices beyond the day they were read.
- Russian and Belarusian quality of the candidates — the comparison of point 4 is the measurement.
- The token estimate per Place: reasoning tokens and prompt caching are not included.
