# CHIPS: Current Highlights, Insights and Plain-language Summaries

A daily briefing on artificial intelligence. It finds the news, summarizes it in plain English with links to every source, teaches one idea a day, and shares everything through a website, a JSON API, an MCP server and RSS.

## How it works

1. Each morning a GitHub Action reads about 30 news and research feeds and searches the web (GDELT and Hacker News, plus Tavily if you add a key).
2. It groups reports of the same event, ranks them, and reads the top articles where the site's `robots.txt` allows it.
3. An AI model writes the summaries. Each one is checked for structure and for copied passages. Source links come from the collector, never from the model.
4. The briefing is saved in `data/editions/`, and the site is rebuilt and published on Cloudflare.

If anything fails, yesterday's briefing stays up and GitHub emails you.

## Put it online

You need a free GitHub account and a free Cloudflare account. No credit card.

1. **Push this folder to a public GitHub repository.** Actions are free for public repositories.
2. **Create a Cloudflare API token.** In the Cloudflare dashboard, open *My Profile > API Tokens > Create Token*, start from the *Edit Cloudflare Workers* template, and add the permission *Account > Workers AI > Read*.
3. **Open Workers & Pages once** in the dashboard. This picks your free `workers.dev` address and shows your Account ID.
4. **Add two secrets** in the GitHub repository under *Settings > Secrets and variables > Actions*: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. **Run it.** Open *Actions > Daily briefing > Run workflow*. The last step prints your public address.

## Optional settings

| Name | Kind | What it does |
| --- | --- | --- |
| `TAVILY_API_KEY` | secret | Adds a broader and steadier web search. Tavily has a free plan. |
| `LLM_BASE_URL`, `LLM_MODEL` | variables | Use another AI service that supports the chat completions format. |
| `LLM_API_KEY` | secret | Key for that service. |

Without these, summaries use `@cf/openai/gpt-oss-120b` on Cloudflare Workers AI, inside its free daily allowance.

## Work on it locally

```
npm install
npm run dev        # http://localhost:8787
npm test           # run "npm run build" first
npm run collect    # makes today's briefing; needs the Cloudflare or LLM_ settings above
```

- Sources and searches: `collector/sources.mjs`
- Topics: `collector/topics.mjs`
- Writing style: the prompts in `collector/summarize.mjs`
- Look and layout: `site/style.css` and `collector/build.mjs`
- Update time: the `cron` line in `.github/workflows/daily.yml`

## Free plan limits

- Pages and data files: free, with no request limit.
- API and MCP: 100,000 requests a day in total.
- Workers AI: 10,000 "neurons" a day. A briefing is estimated to use under half.
