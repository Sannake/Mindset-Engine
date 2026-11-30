# Mindset Engine prototype: deployable copy

This folder is a static page (`index.html`) plus one optional serverless function (`api/classify.js`) that scores the sample articles with an OpenAI GPT model.

## Deploy on Vercel with GPT scoring

1. Create a new Vercel project from this folder (`site/` is the project root, no build step).
2. In Project Settings > Environment Variables, add:
   - `OPENAI_API_KEY`: your own key (required for live scoring)
   - `OPENAI_MODEL`: optional, defaults to `gpt-4o-mini`
3. Deploy, then open the site. It always opens in Demo mode (fixed sample records). The mode bar runs a health check (`GET /api/classify`); when it passes, the "Connected" button is enabled. Choose Connected, then "Score 12 sample pages". Nothing is sent to the model until you press that button.

Without a key, `GET /api/classify` answers `{ready:false}`, Connected stays disabled and the page uses Demo mode. As a plain static host (GitHub Pages, Netlify drop), the function does not run and the page also stays in Demo mode.

## Live articles (about 1,000 real pages)

In the bottom strip on Overview, set the request list to **Live articles**. The page loads about 1,000 real articles (about 250 each for personal finance, autos, travel and health) from Wikipedia's public API, straight from the browser. No key is needed for this step, and nothing is sent to the model yet.

Then choose **Connected** and press **Score 1000 articles**. The page sends 6 articles per call to `/api/classify`, at most 3 calls at a time (about 167 calls in total). Progress shows in the strip, and **Stop** ends the run; unfinished pages can be re-run with **Retry failed**. The articles and the scores are kept in this browser for 24 hours, so reloading does not call Wikipedia or the model again.

- A page's site section is the topic it was found under (it stands in for a publisher-declared section).
- The baseline arm uses an assumed keyword blocklist on live articles (words such as "killed" or "suicide").
- Ads, bids, reserves and the 70% publisher share are still simulated. Only the article text and the model's scores are real.
- "Rule-breaking serves" needs hand-checked labels, which only the 12 sample pages have, so it reads "Not labelled" for live articles.
- Tables show the first 100 rows; the CSV download has all of them.
- Estimated cost of one full run with gpt-4o-mini: well under $1 (an estimate from typical token counts, not a measurement).

`vercel.json` raises the scoring function's time limit to 60 seconds so a batch does not time out.

Inside the Claude artifact, outside requests are blocked, so live articles cannot load there; the page says so.

## What the endpoint does

- `GET /api/classify` tells the page whether a model is configured.
- `POST /api/classify` with `{pages:[{id,title,text}]}` (1 to 12 pages, text cut to 6,000 characters) sends one fixed classification prompt to OpenAI in JSON mode and returns the model's JSON. The key never reaches the browser.
- The page re-validates every field before use. Missing, non-numeric or out-of-range values, and unsupported labels, make the answer "invalid": the page is treated as unverified context (never as safe) and goes to the review queue. Valid probabilities are normalised at full precision, evidence phrases that are not in the article text are dropped, and confidence is capped at 0.95.
- Each POST has a 45-second timeout in the page; failed pages can be retried from the mode bar.
- Cross-origin POSTs are refused, but there is no rate limit or login. Add one before sharing the URL widely, because anyone who can open the page can make it spend tokens on your key.

## Status

The endpoint has been tested only with a mocked OpenAI response (`prototype-tests/endpoint-test.js`). It has not been run against the real OpenAI API, because no key was available while building it.

Inside the Claude artifact, the same page asks Claude instead: the artifact cannot call OpenAI (outside requests are blocked, and a key in the page would be public).
