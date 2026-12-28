// Add or remove sources here. `ai: true` means every item is about AI; otherwise items are keyword-filtered.
// weight: how much a single mention from this source counts when ranking (1 to 3).
export const FEEDS = [
  ['OpenAI', 'https://openai.com/news/rss.xml', { ai: true, weight: 3, primary: true }],
  ['Google', 'https://blog.google/technology/ai/rss/', { ai: true, weight: 2, primary: true }],
  ['Google DeepMind', 'https://deepmind.google/blog/rss.xml', { ai: true, weight: 3, primary: true }],
  ['Hugging Face', 'https://huggingface.co/blog/feed.xml', { ai: true, weight: 1.5, primary: true }],
  ['NVIDIA', 'https://blogs.nvidia.com/feed/', { weight: 1.5, primary: true }],
  ['Microsoft Research', 'https://www.microsoft.com/en-us/research/feed/', { weight: 1.5, primary: true }],
  ['AWS Machine Learning', 'https://aws.amazon.com/blogs/machine-learning/feed/', { ai: true, weight: 0.5, primary: true }],
  ['GitHub', 'https://github.blog/ai-and-ml/feed/', { ai: true, weight: 1, primary: true }],
  ['Berkeley AI Research', 'https://bair.berkeley.edu/blog/feed.xml', { ai: true, weight: 2, primary: true }],
  ['MIT News', 'https://news.mit.edu/rss/topic/artificial-intelligence2', { ai: true, weight: 2 }],
  ['NIST', 'https://www.nist.gov/news-events/news/rss.xml', { weight: 2, primary: true }],
  ['TechCrunch', 'https://techcrunch.com/category/artificial-intelligence/feed/', { ai: true, weight: 2 }],
  ['The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', { ai: true, weight: 2 }],
  ['Ars Technica', 'https://arstechnica.com/ai/feed/', { ai: true, weight: 2.5 }],
  ['MIT Technology Review', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', { ai: true, weight: 2.5 }],
  ['VentureBeat', 'https://venturebeat.com/category/ai/feed/', { ai: true, weight: 1.5 }],
  ['Wired', 'https://www.wired.com/feed/tag/ai/latest/rss', { ai: true, weight: 2 }],
  ['The Guardian', 'https://www.theguardian.com/technology/artificialintelligenceai/rss', { ai: true, weight: 2.5 }],
  ['IEEE Spectrum', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', { ai: true, weight: 2 }],
  ['The Decoder', 'https://the-decoder.com/feed/', { ai: true, weight: 2 }],
  ['SiliconANGLE', 'https://siliconangle.com/category/ai/feed/', { ai: true, weight: 1 }],
  ['404 Media', 'https://www.404media.co/rss/', { weight: 2 }],
  ['Simon Willison', 'https://simonwillison.net/atom/everything/', { weight: 1.5 }],
  ['Import AI', 'https://importai.substack.com/feed', { ai: true, weight: 1.5 }],
  ['EFF', 'https://www.eff.org/rss/updates.xml', { weight: 1.5 }],
  ['Tech Policy Press', 'https://techpolicy.press/rss/feed.xml', { weight: 2 }],
  ['STAT', 'https://www.statnews.com/category/health-tech/feed/', { weight: 2 }],
  ['Rest of World', 'https://restofworld.org/feed/latest', { weight: 2 }],
].map(([name, url, o]) => ({ name, url, ...o }));

// Web searches run every day, so stories outside the feeds above still get found.
// The service allows few requests, so these are broad and return up to 250 results each.
export const SEARCHES = [
  '("artificial intelligence" OR "AI model" OR "language model" OR chatbot OR OpenAI OR Anthropic)',
  '("AI regulation" OR "AI law" OR "AI safety" OR "AI chips" OR "AI data center" OR "AI copyright")',
  '("AI jobs" OR "AI in schools" OR "AI in healthcare" OR "AI research" OR humanoid OR robotaxi)',
];
